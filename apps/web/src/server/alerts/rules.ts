import { z } from "zod";

const uuid = z.uuid();
const window = z.number().int().min(1).max(7 * 24 * 60);

/** Configuration schema per alert rule type. */
export const ruleConfigSchemas = {
  error_rate: z.object({
    threshold: z.number().min(0).max(1),
    windowMinutes: window.default(15),
    minExecutions: z.number().int().min(1).max(100000).default(5),
    agentId: uuid.optional(),
  }),
  latency_p95: z.object({
    thresholdMs: z.number().int().min(1).max(3_600_000),
    windowMinutes: window.default(15),
    target: z.enum(["execution", "llm"]).default("execution"),
    agentId: uuid.optional(),
  }),
  budget: z.object({
    period: z.enum(["daily", "monthly"]),
    amountUsd: z.number().positive().max(10_000_000),
    thresholdPct: z.number().int().min(1).max(1000).default(100),
    agentId: uuid.optional(),
  }),
  inactivity: z.object({
    windowMinutes: window.default(60),
    agentId: uuid.optional(),
  }),
  token_spike: z.object({
    windowMinutes: window.default(60),
    multiplier: z.number().min(1.1).max(100).default(3),
    baselineHours: z.number().int().min(2).max(24 * 14).default(24),
    minTokens: z.number().int().min(0).default(1000),
    agentId: uuid.optional(),
  }),
  error_count: z.object({
    threshold: z.number().int().min(1).max(1_000_000),
    windowMinutes: window.default(15),
    agentId: uuid.optional(),
  }),
} as const;

export type RuleType = keyof typeof ruleConfigSchemas;

export const RULE_TYPE_LABELS: Record<RuleType, string> = {
  error_rate: "High failure rate",
  latency_p95: "Excessive latency",
  budget: "Budget threshold",
  inactivity: "Agent inactivity",
  token_spike: "Unusual token consumption",
  error_count: "Repeated errors",
};

export function describeRule(type: RuleType, config: Record<string, unknown>): string {
  const c = config as Record<string, number | string | undefined>;
  switch (type) {
    case "error_rate":
      return `Failure rate above ${Math.round(Number(c.threshold) * 100)}% over ${c.windowMinutes} min (min ${c.minExecutions} executions)`;
    case "latency_p95":
      return `p95 ${c.target === "llm" ? "LLM latency" : "execution time"} above ${c.thresholdMs} ms over ${c.windowMinutes} min`;
    case "budget":
      return `${c.period === "daily" ? "Daily" : "Monthly"} spend reaches ${c.thresholdPct}% of $${c.amountUsd}`;
    case "inactivity":
      return `No executions for ${c.windowMinutes} min`;
    case "token_spike":
      return `Tokens in ${c.windowMinutes} min exceed ${c.multiplier}× the ${c.baselineHours} h average`;
    case "error_count":
      return `One error occurs ${c.threshold}+ times in ${c.windowMinutes} min`;
  }
}
