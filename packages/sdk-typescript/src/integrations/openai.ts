import type { AgentPulse, Span } from "../client";

/**
 * OpenAI integration. Wraps `chat.completions.create`, `responses.create` and
 * `embeddings.create` on an OpenAI client (or any OpenAI-compatible client) so
 * every call is recorded as an LLM span with model, tokens, latency and errors.
 *
 * The client is patched in place and returned. The `openai` package is not a
 * dependency of the SDK; any object with the same shape works.
 */

export interface ObserveOpenAIOptions {
  /** Provider name shown in AgentPulse. Defaults to "openai", or the API host for compatible endpoints. */
  provider?: string;
  /** Record request messages and response content. Default true. */
  capturePayloads?: boolean;
}

type AnyFn = (...args: unknown[]) => unknown;
interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  input_tokens?: number;
  output_tokens?: number;
}

const WRAPPED = Symbol.for("agentpulse.wrapped");

/** True for `domain` itself or any subdomain of it, never for look-alikes such as `evilopenai.com`. */
function isHostOrSubdomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function detectProvider(client: unknown): string {
  const baseURL = (client as { baseURL?: string })?.baseURL;
  if (!baseURL) return "openai";
  try {
    const host = new URL(baseURL).hostname.toLowerCase();
    if (isHostOrSubdomain(host, "openai.com")) return "openai";
    if (isHostOrSubdomain(host, "azure.com")) return "azure-openai";
    return host.replace(/^api\./, "");
  } catch {
    return "openai";
  }
}

function applyUsage(span: Span, usage: Usage | undefined | null) {
  if (!usage) return;
  span.setUsage({
    promptTokens: usage.prompt_tokens ?? usage.input_tokens,
    completionTokens: usage.completion_tokens ?? usage.output_tokens,
    totalTokens: usage.total_tokens,
  });
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return typeof value === "object" && value !== null && typeof (value as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === "function";
}

/**
 * Wraps a streaming response so the span ends when the stream is fully
 * consumed, abandoned (`break`) or fails.
 */
export function wrapStream<T extends AsyncIterable<unknown>>(stream: T, onChunk: (chunk: unknown) => void, end: (error?: unknown) => void): T {
  const original = stream[Symbol.asyncIterator].bind(stream);
  let finished = false;
  const finish = (error?: unknown) => {
    if (finished) return;
    finished = true;
    end(error);
  };
  Object.defineProperty(stream, Symbol.asyncIterator, {
    configurable: true,
    value: () => {
      const iterator = original();
      return {
        async next() {
          try {
            const result = await iterator.next();
            if (result.done) finish();
            else onChunk(result.value);
            return result;
          } catch (error) {
            finish(error);
            throw error;
          }
        },
        async return(value?: unknown) {
          finish();
          return iterator.return ? iterator.return(value) : { done: true as const, value };
        },
        [Symbol.asyncIterator]() {
          return this;
        },
      };
    },
  });
  return stream;
}

export interface StreamHandlers {
  onChunk: (span: Span, chunk: unknown) => void;
  finish: (span: Span) => void;
}

export function wrapMethod(
  pulse: AgentPulse,
  target: Record<string, unknown> | undefined,
  method: string,
  spanName: string,
  provider: string,
  capture: boolean,
  describe: (params: Record<string, unknown>) => { input?: unknown; metadata: Record<string, unknown> },
  extract: (span: Span, result: unknown) => void,
  streamHandlers?: () => StreamHandlers,
) {
  const fn = target?.[method] as (AnyFn & { [WRAPPED]?: boolean }) | undefined;
  if (!target || typeof fn !== "function" || fn[WRAPPED]) return;
  const original = fn.bind(target);
  const wrapped = async (params: Record<string, unknown> = {}, ...rest: unknown[]) => {
    const model = typeof params.model === "string" ? params.model : undefined;
    const { input, metadata } = describe(params);
    const options = { name: spanName, type: "llm" as const, model, provider, input: capture ? input : undefined, metadata, traceName: spanName };

    if (params.stream === true && streamHandlers) {
      const handlers = streamHandlers();
      const handle = pulse.startSpan(options);
      let result: unknown;
      try {
        result = await original(params, ...rest);
      } catch (error) {
        handle.end(error);
        throw error;
      }
      if (!isAsyncIterable(result)) {
        extract(handle.span, result);
        handle.end();
        return result;
      }
      return wrapStream(
        result,
        (chunk) => handlers.onChunk(handle.span, chunk),
        (error) => {
          if (error === undefined) handlers.finish(handle.span);
          handle.end(error);
        },
      );
    }

    return pulse.observe({ ...options, captureResult: false }, async (span) => {
      const result = await original(params, ...rest);
      extract(span, result);
      return result;
    });
  };
  (wrapped as typeof wrapped & { [WRAPPED]?: boolean })[WRAPPED] = true;
  target[method] = wrapped;
}

function describeOpenAI(params: Record<string, unknown>) {
  const metadata: Record<string, unknown> = {};
  for (const key of ["temperature", "max_tokens", "max_completion_tokens", "max_output_tokens", "top_p", "tool_choice", "stream"]) {
    if (params[key] !== undefined) metadata[key] = params[key];
  }
  if (Array.isArray(params.tools)) metadata.tools = params.tools.length;
  return { input: params.messages ?? params.input ?? params.prompt, metadata };
}

export function observeOpenAI<T extends object>(client: T, pulse: AgentPulse, options: ObserveOpenAIOptions = {}): T {
  const provider = options.provider ?? detectProvider(client);
  const capture = options.capturePayloads ?? true;
  const c = client as unknown as {
    chat?: { completions?: Record<string, unknown> };
    responses?: Record<string, unknown>;
    embeddings?: Record<string, unknown>;
  };

  wrapMethod(
    pulse,
    c.chat?.completions,
    "create",
    "openai.chat.completions",
    provider,
    capture,
    describeOpenAI,
    (span, result) => {
      const r = result as { model?: string; usage?: Usage; choices?: { message?: unknown; finish_reason?: string }[] };
      if (r?.model) span.setModel(r.model, provider);
      applyUsage(span, r?.usage);
      if (capture) span.setOutput(r?.choices?.map((ch) => ch.message));
      const reason = r?.choices?.[0]?.finish_reason;
      if (reason) span.setMetadata({ finish_reason: reason });
    },
    () => {
      let content = "";
      return {
        onChunk: (span, chunk) => {
          const c2 = chunk as { model?: string; usage?: Usage; choices?: { delta?: { content?: string } }[] };
          if (c2?.model) span.setModel(c2.model, provider);
          if (c2?.usage) applyUsage(span, c2.usage);
          const delta = c2?.choices?.[0]?.delta?.content;
          if (delta) content += delta;
        },
        finish: (span) => {
          if (capture) span.setOutput({ role: "assistant", content });
        },
      };
    },
  );

  wrapMethod(
    pulse,
    c.responses,
    "create",
    "openai.responses",
    provider,
    capture,
    describeOpenAI,
    (span, result) => {
      const r = result as { model?: string; usage?: Usage; output_text?: string; output?: unknown };
      if (r?.model) span.setModel(r.model, provider);
      applyUsage(span, r?.usage);
      if (capture) span.setOutput(r?.output_text ?? r?.output);
    },
    () => ({
      onChunk: (span, chunk) => {
        const e = chunk as { type?: string; response?: { model?: string; usage?: Usage; output_text?: string } };
        if (e?.type === "response.completed" && e.response) {
          if (e.response.model) span.setModel(e.response.model, provider);
          applyUsage(span, e.response.usage);
          if (capture && e.response.output_text) span.setOutput(e.response.output_text);
        }
      },
      finish: () => {},
    }),
  );

  wrapMethod(pulse, c.embeddings, "create", "openai.embeddings", provider, false, () => ({ metadata: {} }), (span, result) => {
    const r = result as { model?: string; usage?: Usage; data?: unknown[] };
    if (r?.model) span.setModel(r.model, provider);
    applyUsage(span, r?.usage);
    span.setMetadata({ embeddings: r?.data?.length ?? 0 });
  });

  return client;
}
