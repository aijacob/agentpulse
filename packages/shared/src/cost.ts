/**
 * Cost estimation. AgentPulse ships no built-in prices: every price comes from
 * the project's own configuration, so estimates are only as current as the
 * prices you enter.
 */

export interface ModelPrice {
  /** Exact model name, or a prefix ending in `*` such as `gpt-4o*`. */
  modelPattern: string;
  /** USD per one million input (prompt) tokens. */
  inputPerMTok: number;
  /** USD per one million output (completion) tokens. */
  outputPerMTok: number;
}

export type CostSource = "provider" | "estimated" | "none";

export function matchPrice<T extends ModelPrice>(model: string | null | undefined, prices: T[]): T | undefined {
  if (!model) return undefined;
  const name = model.toLowerCase();
  const exact = prices.find((p) => p.modelPattern.toLowerCase() === name);
  if (exact) return exact;
  let best: T | undefined;
  let bestLength = -1;
  for (const price of prices) {
    const pattern = price.modelPattern.toLowerCase();
    if (!pattern.endsWith("*")) continue;
    const prefix = pattern.slice(0, -1);
    if (name.startsWith(prefix) && prefix.length > bestLength) {
      best = price;
      bestLength = prefix.length;
    }
  }
  return best;
}

export function estimateCost(
  promptTokens: number | null | undefined,
  completionTokens: number | null | undefined,
  price: ModelPrice,
): number {
  const input = (promptTokens ?? 0) * price.inputPerMTok;
  const output = (completionTokens ?? 0) * price.outputPerMTok;
  return roundUsd((input + output) / 1_000_000);
}

export function resolveCost(args: {
  providerCostUsd?: number | null;
  model?: string | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  prices: ModelPrice[];
}): { costUsd: number | null; source: CostSource } {
  if (args.providerCostUsd != null) return { costUsd: roundUsd(args.providerCostUsd), source: "provider" };
  const price = matchPrice(args.model, args.prices);
  if (price && (args.promptTokens || args.completionTokens)) {
    return { costUsd: estimateCost(args.promptTokens, args.completionTokens, price), source: "estimated" };
  }
  return { costUsd: null, source: "none" };
}

export function roundUsd(value: number): number {
  return Math.round(value * 1e8) / 1e8;
}

/** Normalises token counts so that a total is always available when parts are. */
export function normalizeUsage(usage?: {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}): { promptTokens: number | null; completionTokens: number | null; totalTokens: number | null } {
  const prompt = usage?.promptTokens ?? null;
  const completion = usage?.completionTokens ?? null;
  let total = usage?.totalTokens ?? null;
  if (total == null && (prompt != null || completion != null)) total = (prompt ?? 0) + (completion ?? 0);
  return { promptTokens: prompt, completionTokens: completion, totalTokens: total };
}
