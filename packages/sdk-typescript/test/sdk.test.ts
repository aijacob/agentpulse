import { describe, expect, it, vi } from "vitest";
import { AgentPulse } from "../src";
import { observeOpenAI } from "../src/integrations/openai";
import { observeAnthropic } from "../src/integrations/anthropic";
import { toSerializable } from "../src/util";

type Batch = { sdk: { name: string }; batch: { type: string; body: Record<string, unknown> }[] };

function fakeServer(responses: (number | Error)[] = []) {
  const batches: Batch[] = [];
  let call = 0;
  const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const next = responses[call++] ?? 200;
    if (next instanceof Error) throw next;
    if (next === 200) batches.push(JSON.parse(String(init?.body)) as Batch);
    return new Response(next === 200 ? JSON.stringify({ accepted: 1, rejected: [] }) : JSON.stringify({ error: { message: "nope" } }), {
      status: next,
      headers: next === 429 ? { "retry-after": "0" } : {},
    });
  });
  const events = () => batches.flatMap((b) => b.batch);
  return { fetch: fetchMock as unknown as typeof fetch, batches, events, fetchMock };
}

function client(server: ReturnType<typeof fakeServer>, extra: Record<string, unknown> = {}) {
  return new AgentPulse({ apiKey: "ap_live_test", endpoint: "http://ap.test", fetch: server.fetch, flushIntervalMs: 60_000, maxRetries: 2, ...extra });
}

describe("tracing", () => {
  it("records a trace with a root span and nested spans, propagating context across awaits", async () => {
    const server = fakeServer();
    const pulse = client(server);
    const agent = pulse.agent({ name: "Support", framework: "custom", environment: "production" });

    const result = await agent.trace(
      async (trace) => {
        await trace.withSpan({ name: "plan", type: "llm", model: "m-1", provider: "p" }, async (span) => {
          span.setUsage({ promptTokens: 10, completionTokens: 5 });
          await new Promise((r) => setTimeout(r, 5));
          // Created in a nested async call: parent comes from async context.
          await (async () => {
            const inner = pulse.currentTrace()!.span({ name: "inner", type: "tool" });
            inner.end();
          })();
          return "planned";
        });
        const manual = trace.span({ name: "manual", type: "function" });
        manual.setOutput({ ok: true });
        manual.end();
        return { answer: 42 };
      },
      { name: "handle-ticket", input: { q: "hi" }, userId: "u1" },
    );
    expect(result).toEqual({ answer: 42 });
    await pulse.shutdown();

    const events = server.events();
    const traces = events.filter((e) => e.type === "trace");
    const spans = events.filter((e) => e.type === "span").map((e) => e.body);
    expect(traces).toHaveLength(2); // start + end
    const end = traces[1]!.body;
    expect(end.status).toBe("success");
    expect(end.output).toEqual({ answer: 42 });
    expect(end.agent).toMatchObject({ name: "Support", environment: "production" });
    expect(end.userId).toBe("u1");

    const root = spans.find((s) => s.type === "agent")!;
    const plan = spans.find((s) => s.name === "plan")!;
    const inner = spans.find((s) => s.name === "inner")!;
    const manual = spans.find((s) => s.name === "manual")!;
    expect(root.parentId).toBeNull();
    expect(plan.parentId).toBe(root.id);
    expect(inner.parentId).toBe(plan.id);
    expect(manual.parentId).toBe(root.id);
    expect(plan.output).toBe("planned");
    expect(plan.usage).toEqual({ promptTokens: 10, completionTokens: 5 });
    expect(new Set(spans.map((s) => s.traceId)).size).toBe(1);
    expect(String(root.traceId)).toMatch(/^[0-9a-f]{32}$/);
    expect(String(plan.id)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("captures errors on the span and the trace and re-throws", async () => {
    const server = fakeServer();
    const pulse = client(server);
    const agent = pulse.agent({ name: "A" });
    await expect(
      agent.trace(async (trace) => {
        await trace.withSpan({ name: "tool", type: "tool" }, () => {
          throw new TypeError("bad input");
        });
      }),
    ).rejects.toThrow("bad input");
    await pulse.flush();
    const spans = server.events().filter((e) => e.type === "span").map((e) => e.body);
    const tool = spans.find((s) => s.name === "tool")!;
    expect(tool.status).toBe("error");
    expect(tool.error).toMatchObject({ type: "TypeError", message: "bad input" });
    const traceEnd = server.events().filter((e) => e.type === "trace").at(-1)!.body;
    expect(traceEnd.status).toBe("error");
  });

  it("keeps concurrent traces separate", async () => {
    const server = fakeServer();
    const pulse = client(server);
    const agent = pulse.agent({ name: "A" });
    await Promise.all(
      [1, 2, 3].map((i) =>
        agent.trace(async (trace) => {
          await new Promise((r) => setTimeout(r, 10 - i * 3));
          pulse.currentTrace()!.span({ name: `s${i}` }).end();
          expect(pulse.currentTrace()).toBe(trace);
        }),
      ),
    );
    await pulse.flush();
    const spans = server.events().filter((e) => e.type === "span" && String(e.body.name).startsWith("s")).map((e) => e.body);
    const roots = server.events().filter((e) => e.type === "span" && e.body.type === "agent").map((e) => e.body);
    for (const s of spans) {
      const root = roots.find((r) => r.traceId === s.traceId)!;
      expect(s.parentId).toBe(root.id);
    }
  });

  it("drops payloads when capture is off and applies the redact hook", async () => {
    const server = fakeServer();
    const pulse = client(server, { capturePayloads: false, redact: (v: unknown) => ({ redacted: true, v }) });
    await pulse.agent({ name: "A" }).trace(() => "secret", { input: "secret input", metadata: { k: 1 } });
    await pulse.flush();
    const end = server.events().filter((e) => e.type === "trace").at(-1)!.body;
    expect(end.input).toBeUndefined();
    expect(end.output).toBeUndefined();
    expect(end.metadata).toEqual({ redacted: true, v: { k: 1 } });
  });

  it("is a no-op without an API key", async () => {
    const server = fakeServer();
    const pulse = new AgentPulse({ fetch: server.fetch, apiKey: undefined, enabled: false });
    expect(await pulse.agent({ name: "A" }).trace(() => 1)).toBe(1);
    await pulse.flush();
    expect(server.fetchMock).not.toHaveBeenCalled();
  });
});

describe("transport", () => {
  it("batches by size", async () => {
    const server = fakeServer();
    const pulse = client(server, { maxBatchSize: 3 });
    const agent = pulse.agent({ name: "A" });
    for (let i = 0; i < 3; i++) await agent.trace(() => i);
    await pulse.flush();
    expect(server.batches.length).toBeGreaterThan(1);
    expect(server.batches.every((b) => b.batch.length <= 3)).toBe(true);
    expect(server.batches[0]!.sdk.name).toBe("agentpulse-ts");
  });

  it("retries 5xx, 429 and network errors, then succeeds", async () => {
    const server = fakeServer([503, new Error("ECONNRESET"), 429, 200]);
    const errors: Error[] = [];
    const pulse = client(server, { maxRetries: 3, onError: (e: Error) => errors.push(e) });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await pulse.agent({ name: "A" }).trace(() => 1);
    const flushing = pulse.flush();
    await vi.runAllTimersAsync();
    await flushing;
    vi.useRealTimers();
    expect(server.fetchMock).toHaveBeenCalledTimes(4);
    expect(server.batches).toHaveLength(1);
    expect(errors).toHaveLength(0);
  });

  it("does not retry 4xx and reports the failure", async () => {
    const server = fakeServer([400]);
    const errors: Error[] = [];
    const pulse = client(server, { onError: (e: Error) => errors.push(e) });
    await pulse.agent({ name: "A" }).trace(() => 1);
    await pulse.flush();
    expect(server.fetchMock).toHaveBeenCalledTimes(1);
    expect(errors[0]?.message).toContain("HTTP 400");
  });

  it("drops the oldest events when the queue is full", async () => {
    const server = fakeServer();
    const errors: Error[] = [];
    const pulse = client(server, { maxQueueSize: 2, maxBatchSize: 100, onError: (e: Error) => errors.push(e) });
    await pulse.agent({ name: "A" }).trace(() => 1);
    await pulse.flush();
    expect(server.events()).toHaveLength(2);
    expect(errors[0]?.message).toContain("queue is full");
  });
});

describe("serialization", () => {
  it("handles circular references, errors, bigint and functions", () => {
    const a: Record<string, unknown> = { n: 1n, f: function named() {}, e: new Error("x"), d: new Date(0) };
    a.self = a;
    expect(toSerializable(a)).toEqual({ n: "1", f: "[Function named]", e: { name: "Error", message: "x" }, d: "1970-01-01T00:00:00.000Z", self: "[Circular]" });
  });
});

describe("integrations", () => {
  it("records OpenAI chat completions as LLM spans", async () => {
    const server = fakeServer();
    const pulse = client(server);
    const fake = {
      baseURL: "https://api.openai.com/v1",
      chat: {
        completions: {
          create: async (p: { model: string }) => ({
            model: `${p.model}-2025`,
            choices: [{ message: { role: "assistant", content: "hi" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 },
          }),
        },
      },
    };
    const openai = observeOpenAI(fake, pulse);
    await pulse.agent({ name: "A" }).trace(async () => {
      await openai.chat.completions.create({ model: "gpt-x", messages: [{ role: "user", content: "hello" }], temperature: 0 } as never);
    });
    await pulse.flush();
    const llm = server.events().find((e) => e.type === "span" && e.body.type === "llm")!.body;
    expect(llm).toMatchObject({ name: "openai.chat.completions", model: "gpt-x-2025", provider: "openai", usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 } });
    expect(llm.metadata).toMatchObject({ temperature: 0, finish_reason: "stop" });
  });

  it("creates a standalone trace for calls outside a trace and captures failures", async () => {
    const server = fakeServer();
    const pulse = client(server);
    const fake = { baseURL: "https://openrouter.ai/api/v1", chat: { completions: { create: async (_p?: unknown) => { throw Object.assign(new Error("429 Too Many Requests"), { name: "RateLimitError" }); } } } };
    const openai = observeOpenAI(fake, pulse);
    await expect(openai.chat.completions.create({ model: "x" } as never)).rejects.toThrow("429");
    await pulse.flush();
    const span = server.events().find((e) => e.type === "span")!.body;
    expect(span.provider).toBe("openrouter.ai");
    expect(span.error).toMatchObject({ type: "RateLimitError" });
    expect(server.events().filter((e) => e.type === "trace").at(-1)!.body.status).toBe("error");
  });

  it("does not treat look-alike hosts as OpenAI or Azure", async () => {
    const providerFor = async (baseURL: string) => {
      const server = fakeServer();
      const pulse = client(server);
      const fake = { baseURL, chat: { completions: { create: async (_p?: unknown) => ({ model: "m", choices: [] }) } } };
      await observeOpenAI(fake, pulse).chat.completions.create({ model: "m" } as never);
      await pulse.flush();
      return server.events().find((e) => e.type === "span")!.body.provider;
    };
    expect(await providerFor("https://api.openai.com/v1")).toBe("openai");
    expect(await providerFor("https://myres.openai.azure.com/openai")).toBe("azure-openai");
    expect(await providerFor("https://api.evilopenai.com/v1")).toBe("evilopenai.com");
    expect(await providerFor("https://notazure.com/v1")).toBe("notazure.com");
  });

  it("ends streaming spans when the stream is consumed", async () => {
    const server = fakeServer();
    const pulse = client(server);
    async function* stream() {
      yield { model: "gpt-s", choices: [{ delta: { content: "Hel" } }] };
      yield { model: "gpt-s", choices: [{ delta: { content: "lo" } }] };
      yield { model: "gpt-s", choices: [], usage: { prompt_tokens: 4, completion_tokens: 2 } };
    }
    const fake = { chat: { completions: { create: async (_p?: unknown) => stream() } } };
    const openai = observeOpenAI(fake, pulse);
    await pulse.agent({ name: "A" }).trace(async () => {
      const s = (await openai.chat.completions.create({ model: "gpt-s", stream: true } as never)) as AsyncIterable<unknown>;
      for await (const _chunk of s) {
        // consume
      }
    });
    await pulse.flush();
    const llm = server.events().find((e) => e.type === "span" && e.body.type === "llm")!.body;
    expect(llm.output).toEqual({ role: "assistant", content: "Hello" });
    expect(llm.usage).toEqual({ promptTokens: 4, completionTokens: 2 });
  });

  it("records Anthropic messages, including cache tokens", async () => {
    const server = fakeServer();
    const pulse = client(server);
    const fake = {
      messages: {
        create: async (_p?: unknown) => ({ model: "claude-x", content: [{ type: "text", text: "yo" }], stop_reason: "end_turn", usage: { input_tokens: 5, cache_read_input_tokens: 10, output_tokens: 2 } }),
      },
    };
    const anthropic = observeAnthropic(fake, pulse);
    await pulse.agent({ name: "A" }).trace(() => anthropic.messages.create({ model: "claude-x", max_tokens: 10, messages: [] } as never));
    await pulse.flush();
    const llm = server.events().find((e) => e.type === "span" && e.body.type === "llm")!.body;
    expect(llm).toMatchObject({ provider: "anthropic", model: "claude-x", usage: { promptTokens: 15, completionTokens: 2 } });
  });
});
