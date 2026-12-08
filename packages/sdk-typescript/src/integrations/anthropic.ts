import type { AgentPulse } from "../client";
import { wrapMethod } from "./openai";

/**
 * Anthropic integration. Wraps `messages.create` (including `stream: true`)
 * so every call is recorded as an LLM span with model, tokens, latency and
 * errors. The client is patched in place and returned.
 */

export interface ObserveAnthropicOptions {
  /** Provider name shown in AgentPulse. Default "anthropic". */
  provider?: string;
  /** Record request messages and response content. Default true. */
  capturePayloads?: boolean;
}

interface AnthropicUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

export function observeAnthropic<T extends object>(client: T, pulse: AgentPulse, options: ObserveAnthropicOptions = {}): T {
  const provider = options.provider ?? "anthropic";
  const capture = options.capturePayloads ?? true;
  const c = client as unknown as { messages?: Record<string, unknown> };

  wrapMethod(
    pulse,
    c.messages,
    "create",
    "anthropic.messages",
    provider,
    capture,
    (params) => {
      const metadata: Record<string, unknown> = {};
      for (const key of ["max_tokens", "temperature", "top_p", "tool_choice", "stream"]) if (params[key] !== undefined) metadata[key] = params[key];
      if (Array.isArray(params.tools)) metadata.tools = params.tools.length;
      return { input: params.system ? { system: params.system, messages: params.messages } : params.messages, metadata };
    },
    (span, result) => {
      const r = result as { model?: string; usage?: AnthropicUsage; content?: unknown; stop_reason?: string };
      if (r?.model) span.setModel(r.model, provider);
      if (r?.usage) {
        const input = (r.usage.input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0) + (r.usage.cache_read_input_tokens ?? 0);
        span.setUsage({ promptTokens: input, completionTokens: r.usage.output_tokens });
        if (r.usage.cache_read_input_tokens) span.setMetadata({ cache_read_input_tokens: r.usage.cache_read_input_tokens });
      }
      if (capture) span.setOutput(r?.content);
      if (r?.stop_reason) span.setMetadata({ stop_reason: r.stop_reason });
    },
    () => {
      let text = "";
      let input = 0;
      let output = 0;
      return {
        onChunk: (span, chunk) => {
          const e = chunk as {
            type?: string;
            message?: { model?: string; usage?: AnthropicUsage };
            delta?: { type?: string; text?: string; stop_reason?: string };
            usage?: AnthropicUsage;
          };
          if (e?.type === "message_start" && e.message) {
            if (e.message.model) span.setModel(e.message.model, provider);
            const u = e.message.usage ?? {};
            input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
            output = u.output_tokens ?? 0;
          } else if (e?.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text) {
            text += e.delta.text;
          } else if (e?.type === "message_delta") {
            if (e.usage?.output_tokens !== undefined) output = e.usage.output_tokens;
            if (e.delta?.stop_reason) span.setMetadata({ stop_reason: e.delta.stop_reason });
          }
        },
        finish: (span) => {
          span.setUsage({ promptTokens: input, completionTokens: output });
          if (capture) span.setOutput([{ type: "text", text }]);
        },
      };
    },
  );
  return client;
}
