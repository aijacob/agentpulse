import "server-only";
import { tz } from "@/server/sqltime";
import type { ResolvedRange } from "@agentpulse/shared";
import { rawSql } from "../db";

const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const nOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : null);

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

export interface AgentRow {
  id: string;
  name: string;
  description: string | null;
  framework: string | null;
  model: string | null;
  environment: string;
  status: "active" | "archived";
  firstSeenAt: string | null;
  lastActiveAt: string | null;
  totalExecutions: number;
  rangeExecutions: number;
  successRate: number | null;
  avgLatencyMs: number | null;
  costUsd: number;
}

export async function listAgents(
  projectId: string,
  range: ResolvedRange,
  filters: { q?: string; environment?: string; status?: string; framework?: string } = {},
): Promise<AgentRow[]> {
  const q = rawSql();
  const like = filters.q ? `%${filters.q.replace(/[%_\\]/g, (c) => "\\" + c)}%` : null;
  const rows = await q`
    select a.*,
      (select count(*) from traces t where t.project_id = a.project_id and t.agent_id = a.id) as total_executions,
      r.executions, r.successes, r.failures, r.avg_duration, r.cost
    from agents a
    left join lateral (
      select count(*) as executions,
        count(*) filter (where status = 'success') as successes,
        count(*) filter (where status = 'error') as failures,
        avg(duration_ms) filter (where status <> 'running') as avg_duration,
        coalesce(sum(cost_usd), 0) as cost
      from traces t
      where t.project_id = a.project_id and t.agent_id = a.id and t.started_at >= ${tz(range.from)}::timestamptz and t.started_at < ${tz(range.to)}::timestamptz
    ) r on true
    where a.project_id = ${projectId}
      ${like ? q`and (a.name ilike ${like} or a.description ilike ${like})` : q``}
      ${filters.environment ? q`and a.environment = ${filters.environment}` : q``}
      ${filters.framework ? q`and a.framework = ${filters.framework}` : q``}
      ${filters.status === "archived" ? q`and a.status = 'archived'` : filters.status === "all" ? q`` : q`and a.status = 'active'`}
    order by a.last_active_at desc nulls last, a.name`;
  return rows.map((r) => {
    const finished = n(r.successes) + n(r.failures);
    return {
      id: r.id as string,
      name: r.name as string,
      description: (r.description as string | null) ?? null,
      framework: (r.framework as string | null) ?? null,
      model: (r.model as string | null) ?? null,
      environment: r.environment as string,
      status: r.status as "active" | "archived",
      firstSeenAt: iso(r.first_seen_at),
      lastActiveAt: iso(r.last_active_at),
      totalExecutions: n(r.total_executions),
      rangeExecutions: n(r.executions),
      successRate: finished ? n(r.successes) / finished : null,
      avgLatencyMs: nOrNull(r.avg_duration),
      costUsd: n(r.cost),
    };
  });
}

export async function getAgent(projectId: string, agentId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(agentId)) return null;
  const q = rawSql();
  const [row] = await q`
    select a.*, (select count(*) from traces t where t.project_id = a.project_id and t.agent_id = a.id) as total_executions
    from agents a where a.project_id = ${projectId} and a.id = ${agentId}`;
  if (!row) return null;
  return {
    id: row.id as string,
    name: row.name as string,
    description: (row.description as string | null) ?? null,
    framework: (row.framework as string | null) ?? null,
    model: (row.model as string | null) ?? null,
    environment: row.environment as string,
    status: row.status as "active" | "archived",
    registeredManually: Boolean(row.registered_manually),
    firstSeenAt: iso(row.first_seen_at),
    lastActiveAt: iso(row.last_active_at),
    createdAt: iso(row.created_at),
    totalExecutions: n(row.total_executions),
  };
}

export async function agentFacets(projectId: string) {
  const q = rawSql();
  const envs = await q`select distinct environment from agents where project_id = ${projectId} order by 1`;
  const frameworks = await q`select distinct framework from agents where project_id = ${projectId} and framework is not null order by 1`;
  const all = await q`select id, name, environment from agents where project_id = ${projectId} and status = 'active' order by name`;
  return {
    environments: envs.map((r) => r.environment as string),
    frameworks: frameworks.map((r) => r.framework as string),
    agents: all.map((r) => ({ id: r.id as string, name: r.name as string, environment: r.environment as string })),
  };
}

// ---------------------------------------------------------------------------
// Traces
// ---------------------------------------------------------------------------

export interface TraceFilters {
  status?: string | null;
  agentId?: string | null;
  environment?: string | null;
  q?: string | null;
  minDurationMs?: number | null;
  model?: string | null;
  userId?: string | null;
  cursor?: string | null;
  limit?: number;
}

export interface TraceRow {
  id: string;
  name: string | null;
  status: string;
  agentId: string | null;
  agentName: string | null;
  environment: string | null;
  startedAt: string;
  durationMs: number | null;
  totalTokens: number;
  costUsd: number;
  costEstimated: boolean;
  llmCalls: number;
  spanCount: number;
  errorCount: number;
  userId: string | null;
}

/** Keyset pagination on (started_at, id). The cursor is opaque to clients. */
export function encodeCursor(startedAt: string, id: string) {
  return Buffer.from(JSON.stringify([startedAt, id])).toString("base64url");
}
function decodeCursor(cursor: string | null | undefined): [Date, string] | null {
  if (!cursor) return null;
  try {
    const [t, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as [string, string];
    const d = new Date(t);
    return Number.isNaN(d.getTime()) || typeof id !== "string" ? null : [d, id];
  } catch {
    return null;
  }
}

export async function listTraces(projectId: string, range: ResolvedRange, f: TraceFilters = {}) {
  const q = rawSql();
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 200);
  const cursor = decodeCursor(f.cursor);
  const like = f.q ? `%${f.q.replace(/[%_\\]/g, (c) => "\\" + c)}%` : null;
  const rows = await q`
    select t.id, t.name, t.status, t.agent_id, a.name as agent_name, t.environment, t.started_at, t.duration_ms,
      t.total_tokens, t.cost_usd, t.cost_estimated, t.llm_calls, t.span_count, t.error_count, t.user_id
    from traces t left join agents a on a.id = t.agent_id
    where t.project_id = ${projectId} and t.started_at >= ${tz(range.from)}::timestamptz and t.started_at < ${tz(range.to)}::timestamptz
      ${f.status && ["running", "success", "error"].includes(f.status) ? q`and t.status = ${f.status}` : q``}
      ${f.agentId ? q`and t.agent_id = ${f.agentId}` : q``}
      ${f.environment ? q`and t.environment = ${f.environment}` : q``}
      ${f.userId ? q`and t.user_id = ${f.userId}` : q``}
      ${f.minDurationMs ? q`and t.duration_ms >= ${f.minDurationMs}` : q``}
      ${like ? q`and (t.id ilike ${like} or t.name ilike ${like} or a.name ilike ${like} or t.session_id ilike ${like})` : q``}
      ${f.model ? q`and exists (select 1 from spans s where s.project_id = t.project_id and s.trace_id = t.id and s.model = ${f.model})` : q``}
      ${cursor ? q`and (t.started_at, t.id) < (${tz(cursor[0])}::timestamptz, ${cursor[1]})` : q``}
    order by t.started_at desc, t.id desc
    limit ${limit + 1}`;
  const items: TraceRow[] = rows.slice(0, limit).map((r) => ({
    id: r.id as string,
    name: (r.name as string | null) ?? null,
    status: r.status as string,
    agentId: (r.agent_id as string | null) ?? null,
    agentName: (r.agent_name as string | null) ?? null,
    environment: (r.environment as string | null) ?? null,
    startedAt: (r.started_at as Date).toISOString(),
    durationMs: nOrNull(r.duration_ms),
    totalTokens: n(r.total_tokens),
    costUsd: n(r.cost_usd),
    costEstimated: Boolean(r.cost_estimated),
    llmCalls: n(r.llm_calls),
    spanCount: n(r.span_count),
    errorCount: n(r.error_count),
    userId: (r.user_id as string | null) ?? null,
  }));
  const last = items[items.length - 1];
  const nextCursor = rows.length > limit && last ? encodeCursor(last.startedAt, last.id) : null;
  return { items, nextCursor };
}

export interface SpanRow {
  id: string;
  parentId: string | null;
  name: string;
  type: string;
  status: string;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  input: unknown;
  output: unknown;
  metadata: unknown;
  provider: string | null;
  model: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  costUsd: number | null;
  costSource: string;
  error: { type: string | null; category: string | null; message: string | null; stack: string | null; groupId: string | null } | null;
}

export async function getTrace(projectId: string, traceId: string) {
  if (traceId.length > 128) return null;
  const q = rawSql();
  const [t] = await q`
    select t.*, a.name as agent_name, a.framework as agent_framework
    from traces t left join agents a on a.id = t.agent_id
    where t.project_id = ${projectId} and t.id = ${traceId}`;
  if (!t) return null;
  const spanRows = await q`
    select * from spans where project_id = ${projectId} and trace_id = ${traceId} order by started_at, created_at limit 2000`;
  const spans: SpanRow[] = spanRows.map((s) => ({
    id: s.id as string,
    parentId: (s.parent_id as string | null) ?? null,
    name: s.name as string,
    type: s.type as string,
    status: s.status as string,
    startedAt: (s.started_at as Date).toISOString(),
    endedAt: iso(s.ended_at),
    durationMs: nOrNull(s.duration_ms),
    input: s.input ?? null,
    output: s.output ?? null,
    metadata: s.metadata ?? null,
    provider: (s.provider as string | null) ?? null,
    model: (s.model as string | null) ?? null,
    promptTokens: nOrNull(s.prompt_tokens),
    completionTokens: nOrNull(s.completion_tokens),
    totalTokens: nOrNull(s.total_tokens),
    costUsd: nOrNull(s.cost_usd),
    costSource: s.cost_source as string,
    error: s.error_message
      ? {
          type: (s.error_type as string | null) ?? null,
          category: (s.error_category as string | null) ?? null,
          message: s.error_message as string,
          stack: (s.error_stack as string | null) ?? null,
          groupId: (s.error_group_id as string | null) ?? null,
        }
      : null,
  }));
  return {
    id: t.id as string,
    name: (t.name as string | null) ?? null,
    status: t.status as string,
    agentId: (t.agent_id as string | null) ?? null,
    agentName: (t.agent_name as string | null) ?? null,
    agentFramework: (t.agent_framework as string | null) ?? null,
    environment: (t.environment as string | null) ?? null,
    startedAt: (t.started_at as Date).toISOString(),
    endedAt: iso(t.ended_at),
    durationMs: nOrNull(t.duration_ms),
    input: t.input ?? null,
    output: t.output ?? null,
    metadata: t.metadata ?? null,
    error: (t.error as { type?: string; message?: string; stack?: string } | null) ?? null,
    userId: (t.user_id as string | null) ?? null,
    sessionId: (t.session_id as string | null) ?? null,
    tags: (t.tags as string[] | null) ?? [],
    promptTokens: n(t.prompt_tokens),
    completionTokens: n(t.completion_tokens),
    totalTokens: n(t.total_tokens),
    costUsd: n(t.cost_usd),
    costEstimated: Boolean(t.cost_estimated),
    llmCalls: n(t.llm_calls),
    spanCount: n(t.span_count),
    errorCount: n(t.error_count),
    spans,
  };
}
export type TraceDetail = NonNullable<Awaited<ReturnType<typeof getTrace>>>;

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export async function listErrorGroups(
  projectId: string,
  range: ResolvedRange,
  filters: { status?: string | null; category?: string | null; agentId?: string | null; q?: string | null } = {},
) {
  const q = rawSql();
  const like = filters.q ? `%${filters.q.replace(/[%_\\]/g, (c) => "\\" + c)}%` : null;
  const status = filters.status && ["open", "resolved", "ignored"].includes(filters.status) ? filters.status : null;
  const rows = await q`
    select g.*, a.name as agent_name,
      (select count(distinct s.trace_id) from spans s where s.project_id = g.project_id and s.error_group_id = g.id
        and s.started_at >= ${tz(range.from)}::timestamptz and s.started_at < ${tz(range.to)}::timestamptz) as range_count
    from error_groups g left join agents a on a.id = g.agent_id
    where g.project_id = ${projectId} and g.last_seen_at >= ${tz(range.from)}::timestamptz
      ${status ? q`and g.status = ${status}` : q`and g.status <> 'ignored'`}
      ${filters.category ? q`and g.category = ${filters.category}` : q``}
      ${filters.agentId ? q`and g.agent_id = ${filters.agentId}` : q``}
      ${like ? q`and (g.message ilike ${like} or g.type ilike ${like})` : q``}
    order by g.last_seen_at desc
    limit 200`;
  return rows.map((r) => ({
    id: r.id as string,
    type: r.type as string,
    category: r.category as string,
    message: r.message as string,
    spanName: (r.span_name as string | null) ?? null,
    agentId: (r.agent_id as string | null) ?? null,
    agentName: (r.agent_name as string | null) ?? null,
    count: n(r.count),
    rangeCount: n(r.range_count),
    firstSeenAt: (r.first_seen_at as Date).toISOString(),
    lastSeenAt: (r.last_seen_at as Date).toISOString(),
    lastTraceId: (r.last_trace_id as string | null) ?? null,
    status: r.status as string,
  }));
}

export async function getErrorGroup(projectId: string, groupId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(groupId)) return null;
  const q = rawSql();
  const [g] = await q`
    select g.*, a.name as agent_name from error_groups g left join agents a on a.id = g.agent_id
    where g.project_id = ${projectId} and g.id = ${groupId}`;
  if (!g) return null;
  const occurrences = await q`
    select * from (
      select distinct on (s.trace_id) s.trace_id, s.id as span_id, s.name, s.started_at, s.error_message, s.model, a.name as agent_name
      from spans s left join agents a on a.id = s.agent_id
      where s.project_id = ${projectId} and s.error_group_id = ${groupId}
      order by s.trace_id, s.started_at desc
    ) o order by o.started_at desc limit 50`;
  const daily = await q`
    select date_trunc('day', started_at) as d, count(distinct trace_id) as c from spans
    where project_id = ${projectId} and error_group_id = ${groupId} and started_at > now() - interval '30 days'
    group by 1 order by 1`;
  return {
    id: g.id as string,
    type: g.type as string,
    category: g.category as string,
    message: g.message as string,
    spanName: (g.span_name as string | null) ?? null,
    agentId: (g.agent_id as string | null) ?? null,
    agentName: (g.agent_name as string | null) ?? null,
    count: n(g.count),
    firstSeenAt: (g.first_seen_at as Date).toISOString(),
    lastSeenAt: (g.last_seen_at as Date).toISOString(),
    lastTraceId: (g.last_trace_id as string | null) ?? null,
    lastStack: (g.last_stack as string | null) ?? null,
    status: g.status as string,
    occurrences: occurrences.map((o) => ({
      traceId: o.trace_id as string,
      spanId: o.span_id as string,
      name: o.name as string,
      startedAt: (o.started_at as Date).toISOString(),
      message: (o.error_message as string | null) ?? null,
      model: (o.model as string | null) ?? null,
      agentName: (o.agent_name as string | null) ?? null,
    })),
    daily: daily.map((d) => ({ day: (d.d as Date).toISOString().slice(0, 10), count: n(d.c) })),
  };
}

export async function recentActivity(projectId: string, limit = 12) {
  const q = rawSql();
  const rows = await q`
    select t.id, t.name, t.status, t.started_at, t.duration_ms, t.cost_usd, t.total_tokens, a.name as agent_name
    from traces t left join agents a on a.id = t.agent_id
    where t.project_id = ${projectId}
    order by t.started_at desc limit ${limit}`;
  return rows.map((r) => ({
    id: r.id as string,
    name: (r.name as string | null) ?? null,
    status: r.status as string,
    startedAt: (r.started_at as Date).toISOString(),
    durationMs: nOrNull(r.duration_ms),
    costUsd: n(r.cost_usd),
    tokens: n(r.total_tokens),
    agentName: (r.agent_name as string | null) ?? null,
  }));
}
