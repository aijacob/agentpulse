import { describe, expect, it } from "vitest";
import { convertOtlp, normalizeOtlpId } from "@/server/ingest/otlp";
import { isBlockedAddress, postJson } from "@/server/notify/safe-http";
import { RateLimiter } from "@/server/http/ratelimit";
import { nextAttemptDelayMs } from "@/server/notify/deliver";
import { describeRule, ruleConfigSchemas } from "@/server/alerts/rules";
import { channelConfigSchemas, previewConfig } from "@/server/notify/channels";
import { decryptJson, encryptJson, randomBase62 } from "@/server/crypto";
import { roleAtLeast, can } from "@/server/authz";

const ns = (ms: number) => String(BigInt(ms) * 1_000_000n);

describe("OTLP conversion", () => {
  it("maps GenAI semantic conventions to spans and a trace", () => {
    const start = Date.parse("2026-01-01T00:00:00Z");
    const { events, rejected } = convertOtlp({
      resourceSpans: [
        {
          resource: { attributes: [{ key: "service.name", value: { stringValue: "weather-agent" } }, { key: "deployment.environment.name", value: { stringValue: "Production" } }] },
          scopeSpans: [
            {
              scope: { name: "opentelemetry.instrumentation.openai" },
              spans: [
                { traceId: "5b8efff798038103d269b633813fc60c", spanId: "eee19b7ec3c1b174", name: "invoke_agent weather", startTimeUnixNano: ns(start), endTimeUnixNano: ns(start + 2000), attributes: [{ key: "gen_ai.operation.name", value: { stringValue: "invoke_agent" } }] },
                {
                  traceId: "5b8efff798038103d269b633813fc60c",
                  spanId: "eee19b7ec3c1b173",
                  parentSpanId: "eee19b7ec3c1b174",
                  name: "chat gpt-4o",
                  startTimeUnixNano: ns(start + 100),
                  endTimeUnixNano: ns(start + 900),
                  status: { code: 2, message: "rate limited" },
                  attributes: [
                    { key: "gen_ai.system", value: { stringValue: "openai" } },
                    { key: "gen_ai.request.model", value: { stringValue: "gpt-4o" } },
                    { key: "gen_ai.usage.input_tokens", value: { intValue: "120" } },
                    { key: "gen_ai.usage.output_tokens", value: { intValue: 30 } },
                  ],
                  events: [{ name: "exception", attributes: [{ key: "exception.type", value: { stringValue: "RateLimitError" } }, { key: "exception.message", value: { stringValue: "429" } }] }],
                },
                { traceId: "", spanId: "x", name: "bad" },
              ],
            },
          ],
        },
      ],
    });
    expect(rejected).toBe(1);
    const trace = events.find((e) => e.type === "trace");
    expect(trace?.type === "trace" && trace.body.agent).toMatchObject({ name: "weather-agent", environment: "production" });
    const llm = events.find((e) => e.type === "span" && e.body.type === "llm");
    expect(llm?.type === "span" && llm.body).toMatchObject({
      model: "gpt-4o",
      provider: "openai",
      parentId: "eee19b7ec3c1b174",
      usage: { promptTokens: 120, completionTokens: 30 },
      status: "error",
      error: { type: "RateLimitError", message: "429" },
    });
    const agent = events.find((e) => e.type === "span" && e.body.type === "agent");
    expect(agent).toBeDefined();
  });

  it("normalises base64 and zero IDs", () => {
    expect(normalizeOtlpId("AAAAAAAAAAAAAAAAAAAAAA==")).toBeUndefined();
    expect(normalizeOtlpId(Buffer.from("0123456789abcdef", "hex").toString("base64"))).toBe("0123456789abcdef");
    expect(normalizeOtlpId("ABCDEF0123456789")).toBe("abcdef0123456789");
  });
});

describe("SSRF protection", () => {
  it("blocks private, loopback, link-local and mapped addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "100.64.0.1"]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"]) expect(isBlockedAddress(ip), ip).toBe(false);
  });
});

describe("rate limiter", () => {
  it("allows up to the limit per window", () => {
    const rl = new RateLimiter(2, 1000);
    expect(rl.check("k", 0).allowed).toBe(true);
    expect(rl.check("k", 1).allowed).toBe(true);
    expect(rl.check("k", 2).allowed).toBe(false);
    expect(rl.check("other", 2).allowed).toBe(true);
    expect(rl.check("k", 1001).allowed).toBe(true);
  });
});

describe("notifications and alerts", () => {
  it("retries on the documented schedule and then gives up", () => {
    expect([1, 2, 3, 4, 5].map(nextAttemptDelayMs)).toEqual([60_000, 300_000, 900_000, 3_600_000, 14_400_000]);
    expect(nextAttemptDelayMs(6)).toBeNull();
  });

  it("validates channel URLs and never previews secrets", () => {
    expect(channelConfigSchemas.slack.safeParse({ url: "https://evil.example/hook" }).success).toBe(false);
    expect(channelConfigSchemas.discord.safeParse({ url: "https://discord.com/api/webhooks/1/abc" }).success).toBe(true);
    expect(previewConfig("slack", { url: "https://hooks.slack.com/services/T0/B0/secret" })).toBe("https://hooks.slack.com/…");
  });

  it("validates and describes rules", () => {
    expect(ruleConfigSchemas.error_rate.safeParse({ threshold: 2 }).success).toBe(false);
    const cfg = ruleConfigSchemas.budget.parse({ period: "monthly", amountUsd: 50 });
    expect(describeRule("budget", cfg)).toContain("100% of $50");
  });
});

describe("crypto and roles", () => {
  it("round-trips encrypted configs and detects tampering", () => {
    const sealed = encryptJson({ url: "https://hooks.slack.com/services/x" });
    expect(decryptJson(sealed)).toEqual({ url: "https://hooks.slack.com/services/x" });
    const parts = sealed.split(".");
    parts[3] = parts[3]!.slice(0, -2) + (parts[3]!.endsWith("AA") ? "BB" : "AA");
    expect(() => decryptJson(parts.join("."))).toThrow();
  });

  it("generates base62 keys", () => {
    expect(randomBase62(40)).toMatch(/^[0-9A-Za-z]{40}$/);
  });

  it("orders roles", () => {
    expect(roleAtLeast("admin", "member")).toBe(true);
    expect(can("member", "manageKeys")).toBe(false);
    expect(can("viewer", "read")).toBe(true);
    expect(can("owner", "manageProjects")).toBe(true);
  });
});

describe("webhook destinations given as an address", () => {
  // Node never calls the DNS lookup for these, so the check there can't see them.
  it.each(["https://127.0.0.1/", "https://10.0.0.5/hook", "https://169.254.169.254/", "https://[::1]/", "https://[::ffff:7f00:1]/", "https://2130706433/", "https://0x7f.1/"])("refuses %s", async (url) => {
    await expect(postJson(url, {}, {}, 500)).rejects.toThrow(/private or reserved/);
  });
});
