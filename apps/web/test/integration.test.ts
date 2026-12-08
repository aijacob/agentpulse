import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { alertEvents, alertRules, apiKeys, errorGroups, modelPrices, notificationChannels, notificationDeliveries, projectSettings, traces } from "@agentpulse/database";
import { parseIngestBatch, resolveRange, type IngestEvent } from "@agentpulse/shared";
import { db, rawSql } from "@/server/db";
import { createAccountWithOrg, createProject } from "@/server/accounts";
import { ingestBatch } from "@/server/ingest/pipeline";
import { invalidateIngestSettings } from "@/server/ingest/settings-cache";
import { listTraces, getTrace, listErrorGroups } from "@/server/queries/entities";
import { overviewMetrics, errorDistribution } from "@/server/queries/metrics";
import { recalculateEstimatedCosts } from "@/server/costs";
import { evaluateAlerts } from "@/server/alerts/engine";
import { applyRetention } from "@/server/worker";
import { generateApiKey, resolveApiKey } from "@/server/apikeys";
import { encryptJson } from "@/server/crypto";
import { createDemoProject } from "@/server/demo";

const SDK = { kind: "sdk" as const, name: "test" };
let orgId: string;
let projectA: string;
let projectB: string;

function events(raw: unknown[]): IngestEvent[] {
  const parsed = parseIngestBatch({ batch: raw });
  if (!parsed.ok) throw new Error(parsed.error);
  expect(parsed.value.rejected).toEqual([]);
  return parsed.value.events;
}

function run(traceId: string, opts: { at?: number; error?: boolean; agent?: string; model?: string; tokens?: [number, number]; cost?: number; input?: unknown } = {}) {
  const at = opts.at ?? Date.now() - 60_000;
  const err = opts.error ? { type: "RateLimitError", message: `429 Too Many Requests for request ${Math.floor(Math.random() * 1e6)}` } : undefined;
  return events([
    { type: "trace", body: { id: traceId, name: "run", agent: { name: opts.agent ?? "Bot", environment: "production" }, startedAt: at, endedAt: at + 1000, input: opts.input, error: err } },
    { type: "span", body: { id: `${traceId}-llm`, traceId, parentId: `${traceId}-root`, name: "call", type: "llm", model: opts.model ?? "gpt-test-1", provider: "openai", startedAt: at + 10, endedAt: at + 500, usage: opts.tokens ? { promptTokens: opts.tokens[0], completionTokens: opts.tokens[1] } : undefined, costUsd: opts.cost, error: err } },
    { type: "span", body: { id: `${traceId}-root`, traceId, name: "Bot", type: "agent", startedAt: at, endedAt: at + 1000, error: err } },
  ]);
}

beforeAll(async () => {
  const account = await createAccountWithOrg({ name: "Test", email: `t${Date.now()}@example.com`, password: "irrelevant-password" });
  orgId = account.orgId;
  projectA = account.projectId;
  projectB = (await createProject(orgId, "B")).id;
});

describe("ingestion", () => {
  it("stores traces, spans and roll-ups, and is idempotent on retries", async () => {
    const batch = run("idem-1", { tokens: [100, 50], error: true });
    await ingestBatch(projectA, batch, SDK);
    await ingestBatch(projectA, batch, SDK); // SDK retry
    const trace = await getTrace(projectA, "idem-1");
    expect(trace?.spanCount).toBe(2);
    expect(trace?.totalTokens).toBe(150);
    expect(trace?.status).toBe("error");
    const groups = await db.select().from(errorGroups).where(eq(errorGroups.projectId, projectA));
    // One exception that propagated to the root span and the trace is one occurrence.
    expect(groups).toHaveLength(1);
    expect(groups[0]?.count).toBe(1);
    expect(groups[0]?.category).toBe("rate_limit");
  });

  it("groups repeated errors whose messages differ only in IDs", async () => {
    await ingestBatch(projectA, [...run("grp-1", { error: true }), ...run("grp-2", { error: true })], SDK);
    const groups = await db.select().from(errorGroups).where(eq(errorGroups.projectId, projectA));
    expect(groups).toHaveLength(1);
    expect(groups[0]?.count).toBe(3);
    const dist = await errorDistribution(projectA, resolveRange({ range: "24h" }));
    expect(dist).toEqual([{ category: "rate_limit", count: 3 }]);
  });

  it("isolates tenants even when trace IDs collide", async () => {
    await ingestBatch(projectA, run("shared-id", { agent: "A-bot" }), SDK);
    await ingestBatch(projectB, run("shared-id", { agent: "B-bot" }), SDK);
    const a = await getTrace(projectA, "shared-id");
    const b = await getTrace(projectB, "shared-id");
    expect(a?.agentName).toBe("A-bot");
    expect(b?.agentName).toBe("B-bot");
    const listB = await listTraces(projectB, resolveRange({ range: "24h" }));
    expect(listB.items.map((t) => t.id)).toEqual(["shared-id"]);
    expect(await listErrorGroups(projectB, resolveRange({ range: "24h" }))).toHaveLength(0);
  });

  it("redacts secrets before storage and honours payload capture", async () => {
    await ingestBatch(projectA, run("redact-1", { input: { password: "hunter2", note: "key sk-abcdefghijklmnopqrstuvwxyz123" } }), SDK);
    const [row] = await db.select({ input: traces.input }).from(traces).where(eq(traces.id, "redact-1"));
    expect(JSON.stringify(row?.input)).not.toContain("hunter2");
    expect(JSON.stringify(row?.input)).not.toContain("sk-abcdefghij");

    await db.update(projectSettings).set({ capturePayloads: false }).where(eq(projectSettings.projectId, projectA));
    invalidateIngestSettings(projectA);
    await ingestBatch(projectA, run("nocapture-1", { input: { q: "private" } }), SDK);
    const [row2] = await db.select({ input: traces.input }).from(traces).where(eq(traces.id, "nocapture-1"));
    expect(row2?.input).toBeNull();
    await db.update(projectSettings).set({ capturePayloads: true }).where(eq(projectSettings.projectId, projectA));
    invalidateIngestSettings(projectA);
  });
});

describe("costs", () => {
  it("prefers provider-reported cost, estimates from prices, and recalculates", async () => {
    await ingestBatch(projectB, run("cost-provider", { model: "priced-model", tokens: [1_000_000, 0], cost: 9 }), SDK);
    await ingestBatch(projectB, run("cost-unpriced", { model: "priced-model-mini", tokens: [1_000_000, 1_000_000] }), SDK);
    expect((await getTrace(projectB, "cost-unpriced"))?.costUsd).toBe(0);

    await db.insert(modelPrices).values({ projectId: projectB, modelPattern: "priced-model*", inputPerMTok: 2, outputPerMTok: 8 });
    await recalculateEstimatedCosts(projectB);
    const est = await getTrace(projectB, "cost-unpriced");
    expect(est?.costUsd).toBe(10);
    expect(est?.costEstimated).toBe(true);
    expect((await getTrace(projectB, "cost-provider"))?.costUsd).toBe(9);

    await db.insert(modelPrices).values({ projectId: projectB, modelPattern: "priced-model-mini*", inputPerMTok: 1, outputPerMTok: 1 });
    await recalculateEstimatedCosts(projectB);
    expect((await getTrace(projectB, "cost-unpriced"))?.costUsd).toBe(2);

    const m = await overviewMetrics(projectB, resolveRange({ range: "24h" }));
    expect(m.costProviderUsd).toBe(9);
    expect(m.costEstimatedUsd).toBe(2);
  });
});

describe("API keys", () => {
  it("resolves active keys and rejects revoked or expired ones", async () => {
    const k = generateApiKey();
    const [row] = await db.insert(apiKeys).values({ projectId: projectA, name: "t", prefix: k.prefix, keyHash: k.hash }).returning();
    expect((await resolveApiKey(`Bearer ${k.key}`))?.projectId).toBe(projectA);
    expect(await resolveApiKey(`Bearer ${k.key}x`)).toBeNull();
    expect(await resolveApiKey("Basic abc")).toBeNull();
    await db.update(apiKeys).set({ revokedAt: new Date() }).where(eq(apiKeys.id, row!.id));
    expect(await resolveApiKey(`Bearer ${k.key}`)).toBeNull();
    const e = generateApiKey();
    await db.insert(apiKeys).values({ projectId: projectA, name: "e", prefix: e.prefix, keyHash: e.hash, expiresAt: new Date(Date.now() - 1000) });
    expect(await resolveApiKey(`Bearer ${e.key}`)).toBeNull();
  });
});

describe("alerts", () => {
  it("fires once, queues deliveries to the rule's channels, and resolves", async () => {
    const project = (await createProject(orgId, "Alerts")).id;
    const [channel] = await db
      .insert(notificationChannels)
      .values({ projectId: project, name: "hook", type: "webhook", configEncrypted: encryptJson({ url: "https://example.com/hook" }), configPreview: "x" })
      .returning();
    const [rule] = await db
      .insert(alertRules)
      .values({ projectId: project, name: "Failures", type: "error_rate", config: { threshold: 0.2, windowMinutes: 15, minExecutions: 2 }, channelIds: [channel!.id] })
      .returning();
    await ingestBatch(project, [...run("al-1", { error: true }), ...run("al-2", { error: true }), ...run("al-3")], SDK);

    await evaluateAlerts();
    await evaluateAlerts(); // still firing, within cooldown: no second notification
    let events = await db.select().from(alertEvents).where(eq(alertEvents.ruleId, rule!.id));
    expect(events.map((e) => e.status)).toEqual(["triggered"]);
    const deliveries = await db.select().from(notificationDeliveries).where(eq(notificationDeliveries.projectId, project));
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]?.status).toBe("pending");

    // Recover: lots of successes push the failure rate under the threshold.
    await ingestBatch(project, Array.from({ length: 12 }, (_, i) => run(`ok-${i}`)).flat(), SDK);
    await evaluateAlerts();
    events = await db.select().from(alertEvents).where(eq(alertEvents.ruleId, rule!.id));
    expect(events.map((e) => e.status).sort()).toEqual(["resolved", "triggered"]);
  });

  it("evaluates budgets against month-to-date spend", async () => {
    const project = (await createProject(orgId, "Budget")).id;
    await db.insert(alertRules).values({ projectId: project, name: "Budget", type: "budget", config: { period: "monthly", amountUsd: 5, thresholdPct: 100 } });
    await ingestBatch(project, run("b-1", { cost: 6, at: Date.now() - 1000 }), SDK);
    await evaluateAlerts();
    const [r] = await db.select().from(alertRules).where(eq(alertRules.projectId, project));
    expect(r?.state).toBe("firing");
    expect(r?.lastValue).toBe(6);
  });
});

describe("retention and demo data", () => {
  it("deletes data older than the project's retention period", async () => {
    const project = (await createProject(orgId, "Retention")).id;
    await db.update(projectSettings).set({ retentionDays: 1 }).where(eq(projectSettings.projectId, project));
    await ingestBatch(project, [...run("old", { at: Date.now() - 3 * 86_400_000 }), ...run("new")], SDK);
    await applyRetention();
    const rows = await rawSql()`select id from traces where project_id = ${project} order by id`;
    expect(rows.map((r) => r.id)).toEqual(["new"]);
  });

  it("builds a labelled demo project through the real pipeline", async () => {
    const id = await createDemoProject(orgId, 30);
    const [row] = await rawSql()`select is_demo, (select count(*)::int from traces where project_id = ${id}) as n from projects where id = ${id}`;
    expect(row?.is_demo).toBe(true);
    expect(row?.n).toBe(30);
  });
});
