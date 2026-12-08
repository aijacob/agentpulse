import "server-only";
import { tz } from "@/server/sqltime";
import { rawSql } from "../db";
import { spendForPeriod } from "../queries/metrics";
import { ruleConfigSchemas, type RuleType } from "./rules";

export interface Evaluation {
  firing: boolean;
  value: number | null;
  message: string;
}

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

type Evaluator = (projectId: string, config: Record<string, unknown>, now: Date) => Promise<Evaluation>;

const agentClause = (agentId?: string, column = "agent_id") => {
  const q = rawSql();
  return agentId ? q`and ${q(column)} = ${agentId}` : q``;
};

export const evaluators: Record<RuleType, Evaluator> = {
  async error_rate(projectId, raw, now) {
    const c = ruleConfigSchemas.error_rate.parse(raw);
    const since = new Date(now.getTime() - c.windowMinutes * 60_000);
    const [row] = await rawSql()`
      select count(*) filter (where status <> 'running') as finished, count(*) filter (where status = 'error') as failed
      from traces where project_id = ${projectId} and started_at >= ${tz(since)}::timestamptz ${agentClause(c.agentId)}`;
    const finished = n(row?.finished);
    const rate = finished ? n(row?.failed) / finished : 0;
    const firing = finished >= c.minExecutions && rate > c.threshold;
    return { firing, value: rate, message: `Failure rate is ${(rate * 100).toFixed(1)}% (${n(row?.failed)} of ${finished}) over the last ${c.windowMinutes} min.` };
  },

  async latency_p95(projectId, raw, now) {
    const c = ruleConfigSchemas.latency_p95.parse(raw);
    const since = new Date(now.getTime() - c.windowMinutes * 60_000);
    const q = rawSql();
    const [row] =
      c.target === "llm"
        ? await q`select percentile_cont(0.95) within group (order by duration_ms) as p95, count(*) as n from spans
            where project_id = ${projectId} and type = 'llm' and duration_ms is not null and started_at >= ${tz(since)}::timestamptz ${agentClause(c.agentId)}`
        : await q`select percentile_cont(0.95) within group (order by duration_ms) as p95, count(*) as n from traces
            where project_id = ${projectId} and duration_ms is not null and started_at >= ${tz(since)}::timestamptz ${agentClause(c.agentId)}`;
    const p95 = row?.p95 === null || row?.p95 === undefined ? null : Number(row.p95);
    return {
      firing: p95 !== null && p95 > c.thresholdMs,
      value: p95,
      message: p95 === null ? "No data in window." : `p95 ${c.target === "llm" ? "LLM latency" : "execution time"} is ${Math.round(p95)} ms over the last ${c.windowMinutes} min.`,
    };
  },

  async budget(projectId, raw, now) {
    const c = ruleConfigSchemas.budget.parse(raw);
    const { costUsd } = await spendForPeriod(projectId, c.period, c.agentId, now);
    const limit = (c.amountUsd * c.thresholdPct) / 100;
    return {
      firing: costUsd >= limit,
      value: costUsd,
      message: `${c.period === "daily" ? "Today's" : "This month's"} spend is $${costUsd.toFixed(2)}, ${((costUsd / c.amountUsd) * 100).toFixed(0)}% of the $${c.amountUsd} budget.`,
    };
  },

  async inactivity(projectId, raw, now) {
    const c = ruleConfigSchemas.inactivity.parse(raw);
    const [row] = await rawSql()`
      select max(started_at) as last from traces where project_id = ${projectId} ${agentClause(c.agentId)}`;
    const last = row?.last instanceof Date ? row.last : null;
    // Never-active targets do not fire: there is nothing to be inactive yet.
    if (!last) return { firing: false, value: null, message: "No executions recorded yet." };
    const minutes = (now.getTime() - last.getTime()) / 60_000;
    return { firing: minutes >= c.windowMinutes, value: Math.round(minutes), message: `No executions for ${Math.round(minutes)} min.` };
  },

  async token_spike(projectId, raw, now) {
    const c = ruleConfigSchemas.token_spike.parse(raw);
    const windowStart = new Date(now.getTime() - c.windowMinutes * 60_000);
    const baselineStart = new Date(windowStart.getTime() - c.baselineHours * 3_600_000);
    const [row] = await rawSql()`
      select coalesce(sum(total_tokens) filter (where started_at >= ${tz(windowStart)}::timestamptz), 0) as current,
        coalesce(sum(total_tokens) filter (where started_at < ${tz(windowStart)}::timestamptz), 0) as baseline
      from spans where project_id = ${projectId} and started_at >= ${tz(baselineStart)}::timestamptz ${agentClause(c.agentId)}`;
    const current = n(row?.current);
    const perWindowBaseline = n(row?.baseline) / ((c.baselineHours * 60) / c.windowMinutes);
    const firing = current >= c.minTokens && perWindowBaseline > 0 && current > perWindowBaseline * c.multiplier;
    return {
      firing,
      value: current,
      message: `${current.toLocaleString()} tokens in the last ${c.windowMinutes} min vs a baseline of ${Math.round(perWindowBaseline).toLocaleString()}.`,
    };
  },

  async error_count(projectId, raw, now) {
    const c = ruleConfigSchemas.error_count.parse(raw);
    const since = new Date(now.getTime() - c.windowMinutes * 60_000);
    const [row] = await rawSql()`
      select s.error_group_id, count(distinct s.trace_id) as n, max(g.message) as message
      from spans s left join error_groups g on g.id = s.error_group_id
      where s.project_id = ${projectId} and s.status = 'error' and s.error_group_id is not null
        and s.started_at >= ${tz(since)}::timestamptz ${agentClause(c.agentId, "s.agent_id")}
      group by s.error_group_id order by n desc limit 1`;
    const count = n(row?.n);
    return {
      firing: count >= c.threshold,
      value: count,
      message: count ? `"${String(row?.message ?? "").slice(0, 160)}" occurred ${count} times in the last ${c.windowMinutes} min.` : "No repeated errors.",
    };
  },
};
