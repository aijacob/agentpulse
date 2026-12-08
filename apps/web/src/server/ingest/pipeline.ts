import "server-only";
import { sql } from "drizzle-orm";
import { agents, errorGroups, ingestionSources, spans, traces } from "@agentpulse/database";
import {
  classifyError,
  errorFingerprint,
  normalizeUsage,
  redact,
  resolveCost,
  truncatePayload,
  type IngestEvent,
  type SpanEvent,
  type TraceEvent,
} from "@agentpulse/shared";
import { db, rawSql } from "../db";
import { getIngestSettings, type IngestSettings } from "./settings-cache";
import { publishLive, type LiveEvent } from "../live/bus";

export interface IngestResult {
  traces: number;
  spans: number;
}

export interface IngestSource {
  kind: "sdk" | "otlp" | "http";
  name: string;
  version?: string;
}

function processPayload(value: unknown, settings: IngestSettings): unknown {
  if (value === undefined || value === null) return null;
  if (!settings.capturePayloads) return null;
  const redacted = redact(value, {
    sensitiveKeys: settings.sensitiveKeys,
    redactSecrets: settings.redactSecrets,
    redactEmails: settings.redactEmails,
  });
  return truncatePayload(redacted, settings.maxPayloadBytes) ?? null;
}

/** Metadata is always kept (it is small and structural) but is still redacted and size-limited. */
function processMetadata(value: Record<string, unknown> | undefined, settings: IngestSettings): unknown {
  if (!value) return null;
  const redacted = redact(value, {
    sensitiveKeys: settings.sensitiveKeys,
    redactSecrets: settings.redactSecrets,
    redactEmails: settings.redactEmails,
  });
  return truncatePayload(redacted, Math.min(settings.maxPayloadBytes, 16384));
}

function redactText(value: string | undefined, settings: IngestSettings): string | null {
  if (!value) return null;
  return redact(value, { sensitiveKeys: [], redactSecrets: settings.redactSecrets, redactEmails: settings.redactEmails }) as string;
}

const durationOf = (start: Date, end?: Date) => (end ? Math.max(0, end.getTime() - start.getTime()) : null);

/**
 * Stores a validated batch. Every write is an idempotent upsert keyed by
 * (project, id), so SDK retries never duplicate data or double-count errors.
 */
export async function ingestBatch(projectId: string, events: IngestEvent[], source: IngestSource): Promise<IngestResult> {
  if (events.length === 0) return { traces: 0, spans: 0 };
  const settings = await getIngestSettings(projectId);
  const traceEvents = events.filter((e): e is TraceEvent => e.type === "trace");
  const spanEvents = events.filter((e): e is SpanEvent => e.type === "span");
  const live: LiveEvent[] = [];

  // 1. Agents -------------------------------------------------------------
  const agentIds = new Map<string, string>();
  const agentKey = (name: string, env: string) => `${env}\u0000${name}`;
  const agentRefs = new Map<string, NonNullable<TraceEvent["body"]["agent"]> & { seenAt: Date }>();
  for (const e of traceEvents) {
    const ref = e.body.agent;
    if (!ref) continue;
    const key = agentKey(ref.name, ref.environment);
    const seenAt = e.body.endedAt ?? e.body.startedAt;
    const existing = agentRefs.get(key);
    if (!existing || existing.seenAt < seenAt) agentRefs.set(key, { ...ref, seenAt });
  }
  for (const [key, ref] of agentRefs) {
    const rows = await db
      .insert(agents)
      .values({
        projectId,
        name: ref.name,
        environment: ref.environment,
        framework: ref.framework ?? null,
        model: ref.model ?? null,
        description: ref.description ?? null,
        firstSeenAt: ref.seenAt,
        lastActiveAt: ref.seenAt,
      })
      .onConflictDoUpdate({
        target: [agents.projectId, agents.name, agents.environment],
        set: {
          framework: sql`coalesce(excluded.framework, ${agents.framework})`,
          model: sql`coalesce(excluded.model, ${agents.model})`,
          description: sql`coalesce(${agents.description}, excluded.description)`,
          firstSeenAt: sql`least(coalesce(${agents.firstSeenAt}, excluded.first_seen_at), excluded.first_seen_at)`,
          lastActiveAt: sql`greatest(coalesce(${agents.lastActiveAt}, excluded.last_active_at), excluded.last_active_at)`,
        },
      })
      .returning({ id: agents.id });
    if (rows[0]) agentIds.set(key, rows[0].id);
  }

  // 2. Traces -------------------------------------------------------------
  const touchedTraces = new Set<string>();
  const pendingTraceErrors: (ErrorOccurrence & { id: string })[] = [];
  const tracesWithError = new Set<string>();
  if (traceEvents.some((e) => e.body.error)) {
    const ids = traceEvents.filter((e) => e.body.error).map((e) => e.body.id);
    const rows = await rawSql()`select id from traces where project_id = ${projectId} and id = any(${ids}) and error is not null`;
    for (const row of rows) tracesWithError.add(row.id as string);
  }
  for (const e of traceEvents) {
    const b = e.body;
    const ended = b.endedAt;
    const status = b.status ?? (ended ? (b.error ? "error" : "success") : "running");
    const agentId = b.agent ? (agentIds.get(agentKey(b.agent.name, b.agent.environment)) ?? null) : null;
    touchedTraces.add(b.id);
    await db
      .insert(traces)
      .values({
        projectId,
        id: b.id,
        agentId,
        name: b.name ?? null,
        environment: b.agent?.environment ?? null,
        status,
        startedAt: b.startedAt,
        endedAt: ended ?? null,
        durationMs: durationOf(b.startedAt, ended),
        input: processPayload(b.input, settings),
        output: processPayload(b.output, settings),
        metadata: processMetadata(b.metadata, settings),
        error: b.error
          ? { type: b.error.type ?? "Error", message: redactText(b.error.message, settings), stack: redactText(b.error.stack, settings) }
          : null,
        userId: b.userId ?? null,
        sessionId: b.sessionId ?? null,
        tags: b.tags ?? null,
      })
      .onConflictDoUpdate({
        target: [traces.projectId, traces.id],
        set: {
          agentId: sql`coalesce(excluded.agent_id, ${traces.agentId})`,
          name: sql`coalesce(excluded.name, ${traces.name})`,
          environment: sql`coalesce(excluded.environment, ${traces.environment})`,
          status: sql`case when excluded.status = 'running' then ${traces.status} else excluded.status end`,
          startedAt: sql`least(${traces.startedAt}, excluded.started_at)`,
          endedAt: sql`coalesce(excluded.ended_at, ${traces.endedAt})`,
          durationMs: sql`coalesce(excluded.duration_ms, ${traces.durationMs})`,
          input: sql`coalesce(excluded.input, ${traces.input})`,
          output: sql`coalesce(excluded.output, ${traces.output})`,
          metadata: sql`coalesce(excluded.metadata, ${traces.metadata})`,
          error: sql`coalesce(excluded.error, ${traces.error})`,
          userId: sql`coalesce(excluded.user_id, ${traces.userId})`,
          sessionId: sql`coalesce(excluded.session_id, ${traces.sessionId})`,
          tags: sql`coalesce(excluded.tags, ${traces.tags})`,
          updatedAt: sql`now()`,
        },
      });
    live.push({
      kind: status === "running" ? "execution.started" : status === "error" ? "execution.failed" : "execution.completed",
      traceId: b.id,
      name: b.name ?? b.agent?.name ?? "trace",
      agent: b.agent?.name,
      environment: b.agent?.environment,
      status,
      durationMs: durationOf(b.startedAt, ended) ?? undefined,
    });
    if (b.error && ended && !tracesWithError.has(b.id)) {
      pendingTraceErrors.push({
        id: b.id,
        traceId: b.id,
        agentId,
        type: b.error.type ?? "Error",
        message: redactText(b.error.message, settings) ?? "",
        stack: redactText(b.error.stack, settings),
        spanName: b.name ?? null,
        spanType: "agent",
        at: ended,
        dedupeKey: `trace:${b.id}`,
      });
    }
  }

  // 3. Spans --------------------------------------------------------------
  if (spanEvents.length) {
    // Spans can arrive before their trace event; create a placeholder trace.
    const placeholders = new Map<string, Date>();
    for (const e of spanEvents) {
      touchedTraces.add(e.body.traceId);
      const current = placeholders.get(e.body.traceId);
      if (!current || e.body.startedAt < current) placeholders.set(e.body.traceId, e.body.startedAt);
    }
    for (const [traceId, startedAt] of placeholders) {
      await db.insert(traces).values({ projectId, id: traceId, startedAt, status: "running" }).onConflictDoNothing();
    }

    // Which spans already exist, and were they already errors? (for idempotent error counting)
    const keys = spanEvents.map((e) => `${e.body.traceId}|${e.body.id}`);
    const existing = new Map<string, string>();
    const existingRows = await rawSql()`
      select trace_id, id, status from spans
      where project_id = ${projectId}
        and (trace_id || '|' || id) = any(${keys})`;
    for (const row of existingRows) existing.set(`${row.trace_id}|${row.id}`, row.status as string);
    const countedOccurrences = new Set<string>();

    for (const e of spanEvents) {
      const b = e.body;
      const usage = normalizeUsage(b.usage);
      const cost = resolveCost({
        providerCostUsd: b.costUsd,
        model: b.model,
        promptTokens: usage.promptTokens,
        completionTokens: usage.completionTokens,
        prices: settings.prices,
      });
      const status = b.status ?? (b.error ? "error" : b.endedAt ? "ok" : "running");
      const errorMessage = b.error ? (redactText(b.error.message, settings) ?? "") : null;
      const errorStack = b.error ? redactText(b.error.stack, settings) : null;
      const category = b.error ? classifyError(b.error.type, b.error.message, b.type) : null;

      let errorGroupId: string | null = null;
      const key = `${b.traceId}|${b.id}`;
      const wasError = existing.get(key) === "error";
      if (b.error && !wasError) {
        // An exception that propagates through nested spans is one occurrence:
        // count each (trace, error) pair once and link every span to the group.
        const fingerprint = errorFingerprint({ type: b.error.type ?? "Error", message: errorMessage ?? "" });
        const occurrenceKey = `${b.traceId}|${fingerprint}`;
        const alreadyCounted = countedOccurrences.has(occurrenceKey) || (await traceHasGroup(projectId, b.traceId, fingerprint));
        countedOccurrences.add(occurrenceKey);
        errorGroupId = await recordErrorGroup(
          projectId,
          {
            traceId: b.traceId,
            agentId: null,
            type: b.error.type ?? "Error",
            message: errorMessage ?? "",
            stack: errorStack,
            spanName: b.name,
            spanType: b.type,
            at: b.endedAt ?? b.startedAt,
            dedupeKey: key,
          },
          !alreadyCounted,
        );
      }

      await db
        .insert(spans)
        .values({
          projectId,
          traceId: b.traceId,
          id: b.id,
          parentId: b.parentId ?? null,
          name: b.name,
          type: b.type,
          status,
          startedAt: b.startedAt,
          endedAt: b.endedAt ?? null,
          durationMs: durationOf(b.startedAt, b.endedAt),
          input: processPayload(b.input, settings),
          output: processPayload(b.output, settings),
          metadata: processMetadata(b.metadata, settings),
          provider: b.provider ?? null,
          model: b.model ?? null,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          totalTokens: usage.totalTokens,
          costUsd: cost.costUsd,
          costSource: cost.source,
          errorType: b.error?.type ?? (b.error ? "Error" : null),
          errorCategory: category,
          errorMessage,
          errorStack,
          errorGroupId,
        })
        .onConflictDoUpdate({
          target: [spans.projectId, spans.traceId, spans.id],
          set: {
            parentId: sql`coalesce(excluded.parent_id, ${spans.parentId})`,
            name: sql`excluded.name`,
            type: sql`excluded.type`,
            status: sql`case when excluded.status = 'running' then ${spans.status} else excluded.status end`,
            endedAt: sql`coalesce(excluded.ended_at, ${spans.endedAt})`,
            durationMs: sql`coalesce(excluded.duration_ms, ${spans.durationMs})`,
            input: sql`coalesce(excluded.input, ${spans.input})`,
            output: sql`coalesce(excluded.output, ${spans.output})`,
            metadata: sql`coalesce(excluded.metadata, ${spans.metadata})`,
            provider: sql`coalesce(excluded.provider, ${spans.provider})`,
            model: sql`coalesce(excluded.model, ${spans.model})`,
            promptTokens: sql`coalesce(excluded.prompt_tokens, ${spans.promptTokens})`,
            completionTokens: sql`coalesce(excluded.completion_tokens, ${spans.completionTokens})`,
            totalTokens: sql`coalesce(excluded.total_tokens, ${spans.totalTokens})`,
            costUsd: sql`coalesce(excluded.cost_usd, ${spans.costUsd})`,
            costSource: sql`case when excluded.cost_source = 'none' then ${spans.costSource} else excluded.cost_source end`,
            errorType: sql`coalesce(excluded.error_type, ${spans.errorType})`,
            errorCategory: sql`coalesce(excluded.error_category, ${spans.errorCategory})`,
            errorMessage: sql`coalesce(excluded.error_message, ${spans.errorMessage})`,
            errorStack: sql`coalesce(excluded.error_stack, ${spans.errorStack})`,
            errorGroupId: sql`coalesce(excluded.error_group_id, ${spans.errorGroupId})`,
          },
        });

      if (b.type === "llm" || b.type === "tool" || status === "error") {
        live.push({
          kind: status === "error" ? "span.failed" : b.type === "llm" ? "llm.request" : "tool.call",
          traceId: b.traceId,
          name: b.name,
          status,
          model: b.model,
          spanType: b.type,
          tokens: usage.totalTokens ?? undefined,
          costUsd: cost.costUsd ?? undefined,
          durationMs: durationOf(b.startedAt, b.endedAt) ?? undefined,
        });
      }
    }
  }

  // 4. Roll-ups -----------------------------------------------------------
  const traceIds = [...touchedTraces];
  if (traceIds.length) {
    const q = rawSql();
    await q`
      update traces t set
        prompt_tokens = s.prompt_tokens,
        completion_tokens = s.completion_tokens,
        total_tokens = s.total_tokens,
        cost_usd = s.cost_usd,
        cost_estimated = s.cost_estimated,
        llm_calls = s.llm_calls,
        span_count = s.span_count,
        error_count = s.error_count,
        updated_at = now()
      from (
        select trace_id,
          coalesce(sum(prompt_tokens), 0) as prompt_tokens,
          coalesce(sum(completion_tokens), 0) as completion_tokens,
          coalesce(sum(total_tokens), 0) as total_tokens,
          coalesce(sum(cost_usd), 0) as cost_usd,
          bool_or(cost_source = 'estimated') as cost_estimated,
          count(*) filter (where type = 'llm') as llm_calls,
          count(*) as span_count,
          count(*) filter (where status = 'error') as error_count
        from spans
        where project_id = ${projectId} and trace_id = any(${traceIds})
        group by trace_id
      ) s
      where t.project_id = ${projectId} and t.id = s.trace_id`;
    await q`
      update spans s set agent_id = t.agent_id
      from traces t
      where s.project_id = ${projectId} and s.trace_id = any(${traceIds})
        and t.project_id = s.project_id and t.id = s.trace_id
        and s.agent_id is distinct from t.agent_id`;
    await q`
      update error_groups g set agent_id = t.agent_id
      from traces t
      where g.project_id = ${projectId} and g.last_trace_id = any(${traceIds})
        and t.project_id = g.project_id and t.id = g.last_trace_id
        and g.agent_id is null and t.agent_id is not null`;
  }

  // Trace-level errors are grouped only when no span already captured the failure,
  // so one exception never shows up as two groups.
  if (pendingTraceErrors.length) {
    const ids = pendingTraceErrors.map((p) => p.id);
    const rows = await rawSql()`select id from traces where project_id = ${projectId} and id = any(${ids}) and error_count > 0`;
    const covered = new Set(rows.map((r) => r.id as string));
    for (const occurrence of pendingTraceErrors) {
      if (!covered.has(occurrence.id)) await recordErrorGroup(projectId, occurrence);
    }
  }

  // 5. Source bookkeeping and live events ---------------------------------
  await db
    .insert(ingestionSources)
    .values({ projectId, kind: source.kind, sdkName: source.name, sdkVersion: source.version ?? null, eventCount: events.length })
    .onConflictDoUpdate({
      target: [ingestionSources.projectId, ingestionSources.kind, ingestionSources.sdkName],
      set: {
        eventCount: sql`${ingestionSources.eventCount} + excluded.event_count`,
        sdkVersion: sql`coalesce(excluded.sdk_version, ${ingestionSources.sdkVersion})`,
        lastSeenAt: sql`now()`,
      },
    });

  await publishLive(projectId, live);
  return { traces: traceEvents.length, spans: spanEvents.length };
}

interface ErrorOccurrence {
  traceId: string;
  agentId: string | null;
  type: string;
  message: string;
  stack: string | null;
  spanName: string | null;
  spanType: string;
  at: Date;
  dedupeKey: string;
}

async function traceHasGroup(projectId: string, traceId: string, fingerprint: string): Promise<boolean> {
  const rows = await rawSql()`
    select 1 from spans s join error_groups g on g.id = s.error_group_id
    where s.project_id = ${projectId} and s.trace_id = ${traceId} and g.fingerprint = ${fingerprint} limit 1`;
  return rows.length > 0;
}

async function recordErrorGroup(projectId: string, e: ErrorOccurrence, increment = true): Promise<string | null> {
  const fingerprint = errorFingerprint({ type: e.type, message: e.message });
  const rows = await db
    .insert(errorGroups)
    .values({
      projectId,
      fingerprint,
      type: e.type.slice(0, 200),
      category: classifyError(e.type, e.message, e.spanType),
      message: e.message.slice(0, 2000),
      spanName: e.spanName,
      agentId: e.agentId,
      count: increment ? 1 : 0,
      firstSeenAt: e.at,
      lastSeenAt: e.at,
      lastTraceId: e.traceId,
      lastStack: e.stack,
    })
    .onConflictDoUpdate({
      target: [errorGroups.projectId, errorGroups.fingerprint],
      set: {
        count: sql`${errorGroups.count} + excluded.count`,
        lastSeenAt: sql`greatest(${errorGroups.lastSeenAt}, excluded.last_seen_at)`,
        firstSeenAt: sql`least(${errorGroups.firstSeenAt}, excluded.first_seen_at)`,
        lastTraceId: sql`excluded.last_trace_id`,
        lastStack: sql`coalesce(excluded.last_stack, ${errorGroups.lastStack})`,
        message: sql`excluded.message`,
        agentId: sql`coalesce(excluded.agent_id, ${errorGroups.agentId})`,
        // A resolved error that happens again is a regression and reopens.
        status: sql`case when ${errorGroups.status} = 'resolved' then 'open' else ${errorGroups.status} end`,
      },
    })
    .returning({ id: errorGroups.id });
  return rows[0]?.id ?? null;
}
