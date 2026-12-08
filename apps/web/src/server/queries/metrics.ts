import "server-only";
import { tz } from "@/server/sqltime";
import type { ResolvedRange } from "@agentpulse/shared";
import { rawSql } from "../db";

export interface MetricFilters {
  agentId?: string | null;
  environment?: string | null;
}

const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const nOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function traceFilter(f: MetricFilters, alias = "t") {
  const q = rawSql();
  return q`
    ${f.agentId ? q`and ${q(alias)}.agent_id = ${f.agentId}` : q``}
    ${f.environment ? q`and ${q(alias)}.environment = ${f.environment}` : q``}`;
}

function spanFilter(f: MetricFilters, alias = "s") {
  const q = rawSql();
  return q`
    ${f.agentId ? q`and ${q(alias)}.agent_id = ${f.agentId}` : q``}
    ${f.environment ? q`and exists (select 1 from agents a where a.id = ${q(alias)}.agent_id and a.environment = ${f.environment})` : q``}`;
}

const bucketSeconds = (range: ResolvedRange) => Math.round(range.bucketMs / 1000);

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export interface OverviewMetrics {
  executions: number;
  successes: number;
  failures: number;
  running: number;
  activeAgents: number;
  llmRequests: number;
  totalTokens: number;
  costUsd: number;
  costProviderUsd: number;
  costEstimatedUsd: number;
  avgDurationMs: number | null;
  avgLlmLatencyMs: number | null;
  successRate: number | null;
  errorRate: number | null;
}

export async function overviewMetrics(projectId: string, range: ResolvedRange, f: MetricFilters = {}): Promise<OverviewMetrics> {
  const q = rawSql();
  const [t] = await q`
    select count(*) as executions,
      count(*) filter (where status = 'success') as successes,
      count(*) filter (where status = 'error') as failures,
      count(*) filter (where status = 'running') as running,
      count(distinct agent_id) as active_agents,
      avg(duration_ms) filter (where status <> 'running') as avg_duration
    from traces t
    where t.project_id = ${projectId} and t.started_at >= ${tz(range.from)}::timestamptz and t.started_at < ${tz(range.to)}::timestamptz ${traceFilter(f)}`;
  const [s] = await q`
    select count(*) filter (where type = 'llm') as llm_requests,
      avg(duration_ms) filter (where type = 'llm') as avg_llm_latency,
      coalesce(sum(total_tokens), 0) as total_tokens,
      coalesce(sum(cost_usd), 0) as cost,
      coalesce(sum(cost_usd) filter (where cost_source = 'provider'), 0) as cost_provider,
      coalesce(sum(cost_usd) filter (where cost_source = 'estimated'), 0) as cost_estimated
    from spans s
    where s.project_id = ${projectId} and s.started_at >= ${tz(range.from)}::timestamptz and s.started_at < ${tz(range.to)}::timestamptz ${spanFilter(f)}`;
  const executions = n(t?.executions);
  const finished = n(t?.successes) + n(t?.failures);
  return {
    executions,
    successes: n(t?.successes),
    failures: n(t?.failures),
    running: n(t?.running),
    activeAgents: n(t?.active_agents),
    llmRequests: n(s?.llm_requests),
    totalTokens: n(s?.total_tokens),
    costUsd: n(s?.cost),
    costProviderUsd: n(s?.cost_provider),
    costEstimatedUsd: n(s?.cost_estimated),
    avgDurationMs: nOrNull(t?.avg_duration),
    avgLlmLatencyMs: nOrNull(s?.avg_llm_latency),
    successRate: finished ? n(t?.successes) / finished : null,
    errorRate: finished ? n(t?.failures) / finished : null,
  };
}

export interface SeriesPoint {
  t: string;
  executions: number;
  errors: number;
  tokens: number;
  cost: number;
  llmRequests: number;
  avgLatency: number | null;
}

export async function timeSeries(projectId: string, range: ResolvedRange, f: MetricFilters = {}): Promise<SeriesPoint[]> {
  const q = rawSql();
  const sec = bucketSeconds(range);
  const rows = await q`
    with buckets as (
      select generate_series(
        date_bin(${sec} * interval '1 second', ${tz(range.from)}::timestamptz, timestamptz '2000-01-01'),
        ${tz(range.to)}::timestamptz,
        ${sec} * interval '1 second') as b
    ),
    t as (
      select date_bin(${sec} * interval '1 second', started_at, timestamptz '2000-01-01') as b,
        count(*) as executions, count(*) filter (where status = 'error') as errors
      from traces t
      where t.project_id = ${projectId} and t.started_at >= ${tz(range.from)}::timestamptz and t.started_at < ${tz(range.to)}::timestamptz ${traceFilter(f)}
      group by 1
    ),
    s as (
      select date_bin(${sec} * interval '1 second', started_at, timestamptz '2000-01-01') as b,
        coalesce(sum(total_tokens), 0) as tokens, coalesce(sum(cost_usd), 0) as cost,
        count(*) filter (where type = 'llm') as llm_requests,
        avg(duration_ms) filter (where type = 'llm') as avg_latency
      from spans s
      where s.project_id = ${projectId} and s.started_at >= ${tz(range.from)}::timestamptz and s.started_at < ${tz(range.to)}::timestamptz ${spanFilter(f)}
      group by 1
    )
    select buckets.b, t.executions, t.errors, s.tokens, s.cost, s.llm_requests, s.avg_latency
    from buckets left join t on t.b = buckets.b left join s on s.b = buckets.b
    order by buckets.b`;
  return rows.map((r) => ({
    t: (r.b as Date).toISOString(),
    executions: n(r.executions),
    errors: n(r.errors),
    tokens: n(r.tokens),
    cost: n(r.cost),
    llmRequests: n(r.llm_requests),
    avgLatency: nOrNull(r.avg_latency),
  }));
}

export interface AgentRanking {
  agentId: string;
  name: string;
  environment: string;
  executions: number;
  failures: number;
  successRate: number | null;
  avgDurationMs: number | null;
  costUsd: number;
  tokens: number;
}

export async function agentRankings(projectId: string, range: ResolvedRange, f: MetricFilters = {}, limit = 10): Promise<AgentRanking[]> {
  const q = rawSql();
  const rows = await q`
    select a.id, a.name, a.environment,
      count(t.id) as executions,
      count(t.id) filter (where t.status = 'error') as failures,
      count(t.id) filter (where t.status = 'success') as successes,
      avg(t.duration_ms) filter (where t.status <> 'running') as avg_duration,
      coalesce(sum(t.cost_usd), 0) as cost,
      coalesce(sum(t.total_tokens), 0) as tokens
    from traces t join agents a on a.id = t.agent_id
    where t.project_id = ${projectId} and t.started_at >= ${tz(range.from)}::timestamptz and t.started_at < ${tz(range.to)}::timestamptz ${traceFilter(f)}
    group by a.id
    order by executions desc
    limit ${limit}`;
  return rows.map((r) => {
    const finished = n(r.successes) + n(r.failures);
    return {
      agentId: r.id as string,
      name: r.name as string,
      environment: r.environment as string,
      executions: n(r.executions),
      failures: n(r.failures),
      successRate: finished ? n(r.successes) / finished : null,
      avgDurationMs: nOrNull(r.avg_duration),
      costUsd: n(r.cost),
      tokens: n(r.tokens),
    };
  });
}

export interface ModelUsage {
  provider: string | null;
  model: string;
  requests: number;
  failed: number;
  rateLimited: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  estimated: boolean;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
}

export async function modelUsage(projectId: string, range: ResolvedRange, f: MetricFilters = {}): Promise<ModelUsage[]> {
  const q = rawSql();
  const rows = await q`
    select provider, coalesce(model, 'unknown') as model,
      count(*) as requests,
      count(*) filter (where status = 'error') as failed,
      count(*) filter (where error_category = 'rate_limit') as rate_limited,
      coalesce(sum(prompt_tokens), 0) as prompt_tokens,
      coalesce(sum(completion_tokens), 0) as completion_tokens,
      coalesce(sum(total_tokens), 0) as total_tokens,
      coalesce(sum(cost_usd), 0) as cost,
      bool_or(cost_source = 'estimated') as estimated,
      avg(duration_ms) as avg_latency,
      percentile_cont(0.95) within group (order by duration_ms) as p95_latency
    from spans s
    where s.project_id = ${projectId} and s.type = 'llm' and s.started_at >= ${tz(range.from)}::timestamptz and s.started_at < ${tz(range.to)}::timestamptz ${spanFilter(f)}
    group by 1, 2
    order by requests desc`;
  return rows.map((r) => ({
    provider: (r.provider as string | null) ?? null,
    model: r.model as string,
    requests: n(r.requests),
    failed: n(r.failed),
    rateLimited: n(r.rate_limited),
    promptTokens: n(r.prompt_tokens),
    completionTokens: n(r.completion_tokens),
    totalTokens: n(r.total_tokens),
    costUsd: n(r.cost),
    estimated: Boolean(r.estimated),
    avgLatencyMs: nOrNull(r.avg_latency),
    p95LatencyMs: nOrNull(r.p95_latency),
  }));
}

export async function errorDistribution(projectId: string, range: ResolvedRange, f: MetricFilters = {}) {
  const q = rawSql();
  // One failure that propagates through nested spans counts once per trace.
  const rows = await q`
    select g.category, count(distinct (s.trace_id, s.error_group_id)) as count
    from spans s join error_groups g on g.id = s.error_group_id
    where s.project_id = ${projectId} and s.status = 'error'
      and s.started_at >= ${tz(range.from)}::timestamptz and s.started_at < ${tz(range.to)}::timestamptz ${spanFilter(f)}
    group by 1 order by 2 desc`;
  return rows.map((r) => ({ category: r.category as string, count: n(r.count) }));
}

export interface ProviderUsage {
  provider: string;
  requests: number;
  totalTokens: number;
  costUsd: number;
  failed: number;
}

export async function providerUsage(projectId: string, range: ResolvedRange, f: MetricFilters = {}): Promise<ProviderUsage[]> {
  const q = rawSql();
  const rows = await q`
    select coalesce(provider, 'unknown') as provider, count(*) as requests,
      coalesce(sum(total_tokens), 0) as tokens, coalesce(sum(cost_usd), 0) as cost,
      count(*) filter (where status = 'error') as failed
    from spans s
    where s.project_id = ${projectId} and s.type = 'llm' and s.started_at >= ${tz(range.from)}::timestamptz and s.started_at < ${tz(range.to)}::timestamptz ${spanFilter(f)}
    group by 1 order by cost desc, requests desc`;
  return rows.map((r) => ({
    provider: r.provider as string,
    requests: n(r.requests),
    totalTokens: n(r.tokens),
    costUsd: n(r.cost),
    failed: n(r.failed),
  }));
}

// ---------------------------------------------------------------------------
// Cost intelligence
// ---------------------------------------------------------------------------

export async function dailyCost(projectId: string, from: Date, to: Date, f: MetricFilters = {}) {
  const q = rawSql();
  const rows = await q`
    with days as (
      select generate_series(date_trunc('day', ${tz(from)}::timestamptz at time zone 'UTC'), date_trunc('day', ${tz(to)}::timestamptz at time zone 'UTC'), interval '1 day') as d
    ),
    c as (
      select date_trunc('day', started_at at time zone 'UTC') as d,
        coalesce(sum(cost_usd) filter (where cost_source = 'provider'), 0) as provider,
        coalesce(sum(cost_usd) filter (where cost_source = 'estimated'), 0) as estimated,
        coalesce(sum(total_tokens), 0) as tokens
      from spans s
      where s.project_id = ${projectId} and s.started_at >= ${tz(from)}::timestamptz and s.started_at < ${tz(to)}::timestamptz ${spanFilter(f)}
      group by 1
    )
    select days.d, c.provider, c.estimated, c.tokens from days left join c on c.d = days.d order by days.d`;
  return rows.map((r) => ({
    day: (r.d as Date).toISOString().slice(0, 10),
    provider: n(r.provider),
    estimated: n(r.estimated),
    total: n(r.provider) + n(r.estimated),
    tokens: n(r.tokens),
  }));
}

export async function costByAgent(projectId: string, range: ResolvedRange) {
  const q = rawSql();
  const rows = await q`
    select a.id, a.name, a.environment, count(t.id) as executions,
      coalesce(sum(t.cost_usd), 0) as cost, coalesce(sum(t.total_tokens), 0) as tokens,
      bool_or(t.cost_estimated) as estimated
    from traces t join agents a on a.id = t.agent_id
    where t.project_id = ${projectId} and t.started_at >= ${tz(range.from)}::timestamptz and t.started_at < ${tz(range.to)}::timestamptz
    group by a.id order by cost desc limit 20`;
  return rows.map((r) => ({
    agentId: r.id as string,
    name: r.name as string,
    environment: r.environment as string,
    executions: n(r.executions),
    costUsd: n(r.cost),
    tokens: n(r.tokens),
    perExecution: n(r.executions) ? n(r.cost) / n(r.executions) : 0,
    estimated: Boolean(r.estimated),
  }));
}

export async function costByUser(projectId: string, range: ResolvedRange) {
  const q = rawSql();
  const rows = await q`
    select user_id, count(*) as executions, coalesce(sum(cost_usd), 0) as cost
    from traces t
    where t.project_id = ${projectId} and t.user_id is not null and t.started_at >= ${tz(range.from)}::timestamptz and t.started_at < ${tz(range.to)}::timestamptz
    group by user_id order by cost desc limit 10`;
  return rows.map((r) => ({ userId: r.user_id as string, executions: n(r.executions), costUsd: n(r.cost) }));
}

export async function mostExpensiveExecutions(projectId: string, range: ResolvedRange) {
  const q = rawSql();
  const rows = await q`
    select t.id, t.name, t.cost_usd, t.total_tokens, t.started_at, t.cost_estimated, a.name as agent
    from traces t left join agents a on a.id = t.agent_id
    where t.project_id = ${projectId} and t.started_at >= ${tz(range.from)}::timestamptz and t.started_at < ${tz(range.to)}::timestamptz and t.cost_usd > 0
    order by t.cost_usd desc limit 8`;
  return rows.map((r) => ({
    id: r.id as string,
    name: (r.name as string | null) ?? null,
    agent: (r.agent as string | null) ?? null,
    costUsd: n(r.cost_usd),
    tokens: n(r.total_tokens),
    estimated: Boolean(r.cost_estimated),
    startedAt: (r.started_at as Date).toISOString(),
  }));
}

/** Spend in the current UTC day or month, optionally for one agent. Used by budgets. */
export async function spendForPeriod(projectId: string, period: "daily" | "monthly", agentId?: string | null, now = new Date()) {
  const start =
    period === "daily"
      ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
      : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const q = rawSql();
  const [row] = await q`
    select coalesce(sum(cost_usd), 0) as cost from spans s
    where s.project_id = ${projectId} and s.started_at >= ${tz(start)}::timestamptz ${agentId ? q`and s.agent_id = ${agentId}` : q``}`;
  return { start, costUsd: n(row?.cost) };
}

export async function latencyPercentiles(projectId: string, range: ResolvedRange, f: MetricFilters = {}) {
  const q = rawSql();
  const [row] = await q`
    select percentile_cont(0.5) within group (order by duration_ms) as p50,
      percentile_cont(0.95) within group (order by duration_ms) as p95,
      percentile_cont(0.99) within group (order by duration_ms) as p99
    from spans s
    where s.project_id = ${projectId} and s.type = 'llm' and s.duration_ms is not null
      and s.started_at >= ${tz(range.from)}::timestamptz and s.started_at < ${tz(range.to)}::timestamptz ${spanFilter(f)}`;
  return { p50: nOrNull(row?.p50), p95: nOrNull(row?.p95), p99: nOrNull(row?.p99) };
}
