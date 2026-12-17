# Monitor OpenAI calls with AgentPulse

Record every OpenAI API call your agent makes as an LLM span: model, prompt and completion tokens, latency, cost, errors (including `429` rate limits) and, if you want, the messages and responses. Works with the official OpenAI SDKs for TypeScript and Python, with streaming, and with any OpenAI-compatible API (OpenRouter, Together, Groq, vLLM, Ollama's OpenAI endpoint, Azure OpenAI and others).

## TypeScript

```ts
import OpenAI from "openai";
import { AgentPulse } from "@aijacob/agentpulse";
import { observeOpenAI } from "@aijacob/agentpulse/openai";

const pulse = new AgentPulse(); // AGENTPULSE_API_KEY, AGENTPULSE_ENDPOINT
const openai = observeOpenAI(new OpenAI(), pulse);
const agent = pulse.agent({ name: "Support agent", framework: "openai" });

await agent.trace(async () => {
  const res = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: "Where is my order?" }],
  });
  return res.choices[0]?.message.content;
});

await pulse.shutdown();
```

Wrapped methods: `chat.completions.create`, `responses.create`, `embeddings.create`. With `stream: true` the span stays open until the stream is consumed; pass `stream_options: { include_usage: true }` so OpenAI sends token usage in the last chunk.

## Python

```python
from openai import OpenAI          # or AsyncOpenAI
from agentpulse import AgentPulse
from agentpulse.integrations.openai import observe_openai

pulse = AgentPulse()
client = observe_openai(OpenAI(), pulse)
agent = pulse.agent("Support agent", framework="openai")

with agent.trace("handle-ticket"):
    client.chat.completions.create(model="gpt-4o-mini", messages=[{"role": "user", "content": "Where is my order?"}])
```

## OpenAI-compatible providers

Point the client at another base URL; AgentPulse names the provider after the host unless you set it:

```ts
const client = observeOpenAI(new OpenAI({ baseURL: "https://openrouter.ai/api/v1" }), pulse, { provider: "openrouter" });
```

```python
client = observe_openai(OpenAI(base_url="http://localhost:11434/v1"), pulse, provider="ollama")
```

## Options

| TypeScript | Python | Default | |
| --- | --- | --- | --- |
| `provider` | `provider` | from `baseURL` | Provider name shown in dashboards |
| `capturePayloads` | `capture_payloads` | `true` | Record messages and responses |

## Costs

If your gateway returns the actual charge, record it with `span.setCost(usd)` / `span.set_cost(usd)`. Otherwise add your current OpenAI prices under Settings → Model pricing (for example `gpt-4o-mini*`), and AgentPulse estimates cost from tokens. See [pricing](../pricing.md).

## What you get

- LLM usage page: requests, tokens, p50/p95/p99 latency, failures and rate limits per model.
- Costs page: spend per model, agent and day.
- Errors page: `RateLimitError`, timeouts and invalid responses grouped across runs.
- Alerts: for example "p95 LLM latency above 8 s for 15 minutes" or "daily spend above $50".
