# @agentpulse/sdk

TypeScript and JavaScript SDK for [AgentPulse](https://github.com/aijacob/agentpulse), open-source observability for AI agents and LLM applications.

- No runtime dependencies
- Async context propagation (`AsyncLocalStorage`): spans created in nested async calls attach to the right parent
- Background batching, retries with backoff, timeouts; it never throws into your code
- OpenAI and Anthropic integrations, including streaming

Requires Node.js 18.17 or newer (or another runtime with `fetch`, `crypto.getRandomValues` and `node:async_hooks`).

## Install

`@agentpulse/sdk` is not on npm yet. Build it from the repository and install the packed file:

```bash
git clone --depth 1 https://github.com/aijacob/agentpulse
cd agentpulse/packages/sdk-typescript
npm install && npm run build && npm pack   # writes agentpulse-sdk-0.1.0.tgz
cd /path/to/your-project
npm install /path/to/agentpulse/packages/sdk-typescript/agentpulse-sdk-0.1.0.tgz
```

Inside this monorepo, `pnpm --filter @agentpulse/sdk build` builds it in place.

## Quick start

```ts
import { AgentPulse } from "@agentpulse/sdk";

const pulse = new AgentPulse({
  apiKey: process.env.AGENTPULSE_API_KEY,
  endpoint: "http://localhost:3000",
});

const agent = pulse.agent({ name: "Customer support agent", framework: "custom", environment: "production" });

const reply = await agent.trace(
  async (trace) => {
    const orders = await trace.withSpan({ name: "search-orders", type: "tool", input: { customer: 42 } }, async () => {
      return lookupOrders(42);
    });

    return trace.withSpan({ name: "draft-reply", type: "llm", model: "gpt-4o-mini", provider: "openai" }, async (span) => {
      const text = await callModel(orders);
      span.setUsage({ promptTokens: 412, completionTokens: 38 });
      return text; // recorded as the span output
    });
  },
  { name: "handle-ticket", input: { ticket: "Where is my order?" }, userId: "user_42" },
);

await pulse.shutdown(); // flush before a short-lived process exits
```

`agent.trace()` creates a root span of type `agent`; spans without an explicit parent nest under it, or under the span active in the current async context. Errors are recorded on the span and the trace and re-thrown. Return values become outputs.

Manual spans work too:

```ts
await agent.trace(async (trace) => {
  const span = trace.span({ name: "process-request", type: "agent" });
  try {
    span.setOutput({ result: "completed" });
  } catch (error) {
    span.setError(error);
    throw error;
  } finally {
    span.end();
  }
});
```

## Integrations

```ts
import OpenAI from "openai";
import { observeOpenAI } from "@agentpulse/sdk/openai";

const openai = observeOpenAI(new OpenAI(), pulse);
// chat.completions.create, responses.create and embeddings.create become LLM spans,
// with model, token usage, latency and errors. stream: true is supported.
```

```ts
import Anthropic from "@anthropic-ai/sdk";
import { observeAnthropic } from "@agentpulse/sdk/anthropic";

const anthropic = observeAnthropic(new Anthropic(), pulse); // messages.create, including streams
```

OpenAI-compatible APIs work with the OpenAI wrapper; the provider name is taken from the client's `baseURL` host unless you pass `{ provider }`. Calls made outside a trace get a trace of their own.

## API

### `new AgentPulse(options?)`

| Option | Default | |
| --- | --- | --- |
| `apiKey` | `AGENTPULSE_API_KEY` | Without a key the SDK is a no-op. |
| `endpoint` | `AGENTPULSE_ENDPOINT` or `http://localhost:3000` | Base URL of the server. |
| `environment` | `AGENTPULSE_ENVIRONMENT` or `development` | Default agent environment. |
| `enabled` | `true` when a key is present | |
| `capturePayloads` | `true` | `false` sends only timings, tokens, models and errors. |
| `redact` | | `(value, field) => value` applied to inputs, outputs and metadata before sending. |
| `flushIntervalMs` | `1000` | |
| `maxBatchSize` | `100` | Server maximum 500. |
| `maxQueueSize` | `10000` | Oldest events are dropped when full. |
| `timeoutMs` | `10000` | Per request. |
| `maxRetries` | `3` | Network errors, 429 and 5xx; honours `Retry-After`. |
| `fetch` | global `fetch` | |
| `onError` | console warning | Receives send failures. |
| `debug` | `false` | Logs retries and rejected events. |

### Client

| Method | |
| --- | --- |
| `pulse.agent({ name, framework?, model?, description?, environment? })` | Declares an agent. |
| `pulse.trace(fn, options?)` | A trace without an agent. |
| `pulse.observe(spanOptions, fn)` | Runs `fn` in a span under the active trace, or in a new trace. |
| `pulse.startSpan(spanOptions)` | Returns `{ span, end(error?) }` for spans you end yourself (streams, callbacks). |
| `pulse.currentTrace()`, `pulse.currentSpan()` | Active trace and span. |
| `pulse.flush()`, `pulse.shutdown()` | Send queued events; `shutdown` also stops the timer. |

### Agent and Trace

| Method | |
| --- | --- |
| `agent.trace(fn, { name?, input?, metadata?, userId?, sessionId?, tags?, rootSpan?, captureResult? })` | Runs one execution. |
| `agent.startTrace(options)` | A trace you end with `trace.end()`. |
| `trace.span(spanOptions)` | Creates a span (end it with `span.end()`). |
| `trace.withSpan(spanOptions, fn)` | Runs `fn` in a span that ends automatically. |
| `trace.setInput / setOutput / setMetadata / setUserId / setSessionId / addTags / setError` | |

### Span

`span.setInput / setOutput / setMetadata / setModel(model, provider?) / setUsage({ promptTokens, completionTokens, totalTokens }) / setCost(usd) / setError(error) / setStatus / span(options) / withSpan(options, fn) / end()`

`setCost` records a provider-reported cost, which takes precedence over server-side estimates.

Span options: `{ name, type?: "agent" | "llm" | "tool" | "function" | "retrieval" | "http" | "custom", input?, metadata?, model?, provider?, parent?, captureResult? }`.

## License

Apache-2.0. AgentPulse is an open-source project created and maintained by [Athul Iyju Jacob](https://www.athuliyjujacob.com).
