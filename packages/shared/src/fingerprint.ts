import { createHash } from "node:crypto";

/**
 * Normalises an error message so that occurrences that differ only in IDs,
 * numbers, quoted values or hex strings land in the same group.
 */
export function normalizeErrorMessage(message: string): string {
  return message
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<uuid>")
    .replace(/\b0x[0-9a-f]+\b/gi, "<hex>")
    .replace(/\b[0-9a-f]{16,}\b/gi, "<hex>")
    .replace(/(["'`])(?:(?!\1).){1,200}\1/g, "<str>")
    .replace(/\d+(\.\d+)?/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

/** Classifies an error into a coarse category used for grouping and charts. */
export function classifyError(type: string | undefined | null, message: string, spanType?: string): string {
  const haystack = `${type ?? ""} ${message}`.toLowerCase();
  if (/rate.?limit|429|too many requests/.test(haystack)) return "rate_limit";
  if (/timeout|timed out|etimedout|deadline/.test(haystack)) return "timeout";
  if (/invalid (json|response)|parse|schema|validation/.test(haystack)) return "invalid_response";
  if (spanType === "llm") return "llm_error";
  if (spanType === "tool" || spanType === "function") return "tool_error";
  return "exception";
}

export function errorFingerprint(parts: { type?: string | null; message: string; spanName?: string | null; spanType?: string | null }): string {
  const basis = [parts.type ?? "Error", normalizeErrorMessage(parts.message), parts.spanType ?? "", parts.spanName ?? ""].join("|");
  return createHash("sha256").update(basis).digest("hex").slice(0, 32);
}
