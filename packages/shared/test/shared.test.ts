import { describe, expect, it } from "vitest";
import {
  DEFAULT_SENSITIVE_KEYS,
  REDACTED,
  classifyError,
  errorFingerprint,
  estimateCost,
  luhnValid,
  matchPrice,
  normalizeUsage,
  parseIngestBatch,
  redact,
  resolveCost,
  resolveRange,
  truncatePayload,
} from "../src";

const opts = { sensitiveKeys: DEFAULT_SENSITIVE_KEYS, redactSecrets: true, redactEmails: false };

describe("parseIngestBatch", () => {
  it("keeps valid events and reports invalid ones individually", () => {
    const result = parseIngestBatch({
      batch: [
        { type: "trace", body: { id: "t1", startedAt: 1700000000000, agent: { name: "Support" } } },
        { type: "span", body: { id: "s1", traceId: "t1", name: "call", startedAt: "2026-01-01T00:00:00Z", type: "llm" } },
        { type: "span", body: { id: "bad id!", traceId: "t1", name: "x", startedAt: 1 } },
        { type: "unknown" },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.events).toHaveLength(2);
    expect(result.value.rejected.map((r) => r.index)).toEqual([2, 3]);
    const trace = result.value.events[0];
    expect(trace?.type === "trace" && trace.body.agent?.environment).toBe("development");
  });

  it("rejects envelopes without events or with too many", () => {
    expect(parseIngestBatch({ batch: [] }).ok).toBe(false);
    expect(parseIngestBatch({ batch: new Array(501).fill({}) }).ok).toBe(false);
    expect(parseIngestBatch("nope").ok).toBe(false);
  });

  it("rejects invalid timestamps", () => {
    const result = parseIngestBatch({ batch: [{ type: "trace", body: { id: "t", startedAt: "not a date" } }] });
    expect(result.ok && result.value.rejected).toHaveLength(1);
  });
});

describe("redact", () => {
  it("redacts sensitive keys at any depth without touching token counts", () => {
    const input = {
      headers: { Authorization: "Bearer abc", "X-Api-Key": "k" },
      nested: [{ password: "hunter2", max_tokens: 100 }],
      prompt_tokens: 12,
    };
    const out = redact(input, opts) as typeof input;
    expect(out.headers.Authorization).toBe(REDACTED);
    expect(out.headers["X-Api-Key"]).toBe(REDACTED);
    expect(out.nested[0]?.password).toBe(REDACTED);
    expect(out.nested[0]?.max_tokens).toBe(100);
    expect(out.prompt_tokens).toBe(12);
    expect(input.nested[0]?.password).toBe("hunter2");
  });

  it("redacts emails, and stays quick on one endless word", () => {
    const emails = { ...opts, redactEmails: true };
    expect(redact("mail .jo.b-c@old-port.ae, a%b@x.co", emails)).toBe("mail [EMAIL], [EMAIL]");
    const start = Date.now();
    redact("a-".repeat(150_000), emails);
    redact("a.".repeat(150_000), emails);
    expect(Date.now() - start).toBeLessThan(5_000);
  });

  it("redacts secret patterns inside strings", () => {
    const text =
      "key sk-abcdefghijklmnopqrstuvwx and Bearer eyJhbGciOiJIUzI1NiJ9.payloadpart.signaturepart card 4242 4242 4242 4242 ok";
    const out = redact(text, opts) as string;
    expect(out).not.toContain("sk-abcdefghijklmnop");
    expect(out).not.toContain("4242 4242 4242 4242");
    expect(out).toContain("ok");
  });

  it("leaves non-Luhn numbers alone and redacts emails only when asked", () => {
    expect(redact("order 1234 5678 9012 3456", opts)).toBe("order 1234 5678 9012 3456");
    expect(redact("mail a@b.co", opts)).toBe("mail a@b.co");
    expect(redact("mail a@b.co", { ...opts, redactEmails: true })).toBe("mail [EMAIL]");
  });

  it("validates Luhn", () => {
    expect(luhnValid("4242424242424242")).toBe(true);
    expect(luhnValid("4242424242424241")).toBe(false);
  });
});

describe("truncatePayload", () => {
  it("passes small payloads through and truncates large ones", () => {
    expect(truncatePayload({ a: 1 }, 100)).toEqual({ a: 1 });
    const big = truncatePayload({ text: "x".repeat(500) }, 100) as { _truncated: boolean; preview: string };
    expect(big._truncated).toBe(true);
    expect(big.preview.length).toBeLessThanOrEqual(100);
  });
});

describe("cost", () => {
  const prices = [
    { modelPattern: "gpt-4o*", inputPerMTok: 2, outputPerMTok: 8 },
    { modelPattern: "gpt-4o-mini*", inputPerMTok: 0.1, outputPerMTok: 0.4 },
    { modelPattern: "claude-exact", inputPerMTok: 3, outputPerMTok: 15 },
  ];

  it("prefers exact matches, then the longest prefix", () => {
    expect(matchPrice("claude-exact", prices)?.inputPerMTok).toBe(3);
    expect(matchPrice("gpt-4o-mini-2025", prices)?.inputPerMTok).toBe(0.1);
    expect(matchPrice("GPT-4o-2025", prices)?.inputPerMTok).toBe(2);
    expect(matchPrice("unknown", prices)).toBeUndefined();
  });

  it("estimates cost per million tokens", () => {
    expect(estimateCost(1_000_000, 500_000, prices[0]!)).toBe(6);
  });

  it("prefers provider-reported cost", () => {
    expect(resolveCost({ providerCostUsd: 0.5, model: "gpt-4o", promptTokens: 10, prices })).toEqual({ costUsd: 0.5, source: "provider" });
    expect(resolveCost({ model: "gpt-4o", promptTokens: 1000, completionTokens: 0, prices })).toEqual({ costUsd: 0.002, source: "estimated" });
    expect(resolveCost({ model: "other", promptTokens: 1000, prices })).toEqual({ costUsd: null, source: "none" });
  });

  it("derives totals", () => {
    expect(normalizeUsage({ promptTokens: 3, completionTokens: 4 }).totalTokens).toBe(7);
    expect(normalizeUsage(undefined).totalTokens).toBeNull();
  });
});

describe("errors", () => {
  it("groups messages that differ only in variable parts", () => {
    const a = errorFingerprint({ type: "Error", message: "Request 4821 failed after 30s for user 'ana'" });
    const b = errorFingerprint({ type: "Error", message: "Request 99 failed after 12s for user 'bo'" });
    const c = errorFingerprint({ type: "Error", message: "Different failure" });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("classifies errors", () => {
    expect(classifyError("RateLimitError", "429 Too Many Requests")).toBe("rate_limit");
    expect(classifyError(null, "Request timed out")).toBe("timeout");
    expect(classifyError("Error", "boom", "tool")).toBe("tool_error");
  });
});

describe("resolveRange", () => {
  const now = new Date("2026-06-01T12:00:00Z");
  it("defaults to 24h and supports presets", () => {
    expect(resolveRange({}, now).key).toBe("24h");
    const r = resolveRange({ range: "15m" }, now);
    expect(now.getTime() - r.from.getTime()).toBe(15 * 60_000);
    expect(r.bucketMs).toBe(60_000);
  });
  it("accepts valid custom ranges and ignores invalid ones", () => {
    expect(resolveRange({ from: "2026-05-01", to: "2026-05-10" }, now).key).toBe("custom");
    expect(resolveRange({ from: "2026-05-10", to: "2026-05-01" }, now).key).toBe("24h");
  });
});
