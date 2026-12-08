export const TIME_RANGES = ["15m", "1h", "24h", "7d", "30d"] as const;
export type TimeRangeKey = (typeof TIME_RANGES)[number] | "custom";

const RANGE_MS: Record<(typeof TIME_RANGES)[number], number> = {
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  "24h": 24 * 60 * 60_000,
  "7d": 7 * 24 * 60 * 60_000,
  "30d": 30 * 24 * 60 * 60_000,
};

export interface ResolvedRange {
  key: TimeRangeKey;
  from: Date;
  to: Date;
  /** Bucket width used for time series in this range. */
  bucketMs: number;
  bucketLabel: string;
}

const MAX_CUSTOM_RANGE_MS = 400 * 24 * 60 * 60_000;

/**
 * Resolves `?range=24h` or `?from=...&to=...` into concrete dates and a bucket
 * size that keeps charts between roughly 15 and 200 points.
 */
export function resolveRange(params: { range?: string | null; from?: string | null; to?: string | null }, now = new Date()): ResolvedRange {
  if (params.from && params.to) {
    const from = new Date(params.from);
    const to = new Date(params.to);
    if (!Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime()) && from < to && to.getTime() - from.getTime() <= MAX_CUSTOM_RANGE_MS) {
      return { key: "custom", from, to, ...bucketFor(to.getTime() - from.getTime()) };
    }
  }
  const key = (TIME_RANGES as readonly string[]).includes(params.range ?? "") ? (params.range as (typeof TIME_RANGES)[number]) : "24h";
  const span = RANGE_MS[key];
  return { key, from: new Date(now.getTime() - span), to: now, ...bucketFor(span) };
}

function bucketFor(spanMs: number): { bucketMs: number; bucketLabel: string } {
  const options: [number, string][] = [
    [60_000, "1 minute"],
    [5 * 60_000, "5 minutes"],
    [15 * 60_000, "15 minutes"],
    [60 * 60_000, "1 hour"],
    [6 * 60 * 60_000, "6 hours"],
    [24 * 60 * 60_000, "1 day"],
    [7 * 24 * 60 * 60_000, "7 days"],
  ];
  for (const [ms, label] of options) {
    if (spanMs / ms <= 200) return { bucketMs: ms, bucketLabel: label };
  }
  return { bucketMs: 7 * 24 * 60 * 60_000, bucketLabel: "7 days" };
}
