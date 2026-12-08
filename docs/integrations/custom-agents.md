# Instrument a custom agent (any framework, any language)

You do not need a framework integration to use AgentPulse. Three options, from most to least convenient:

## 1. SDK spans (TypeScript or Python)

Wrap each step of your agent loop in a span. Spans created inside other spans nest automatically.

```ts
const agent = pulse.agent({ name: "Planner", framework: "custom" });

await agent.trace(async (trace) => {
  const plan = await trace.withSpan({ name: "plan", type: "llm", model: "my-model", provider: "my-provider" }, async (span) => {
    const out = await callModel(prompt);
    span.setUsage({ promptTokens: out.inputTokens, completionTokens: out.outputTokens });
    return out.text;
  });
  for (const step of parse(plan)) {
    await trace.withSpan({ name: step.tool, type: "tool", input: step.args }, () => tools[step.tool](step.args));
  }
});
```

```python
@pulse.observe(type="tool")
def search_docs(query: str) -> list: ...

@agent.observe()
def run(task: str) -> str:
    docs = search_docs(task)            # tool span
    with pulse.span("answer", type="llm", model="my-model") as span:
        out = call_model(task, docs)
        span.set_usage(prompt_tokens=out.input_tokens, completion_tokens=out.output_tokens)
        return out.text
```

Span types: `agent`, `llm`, `tool`, `function`, `retrieval`, `http`, `custom`. Only `llm` spans count as LLM requests in analytics.

## 2. OpenTelemetry

Already using OpenTelemetry? Send GenAI spans over OTLP/HTTP JSON. See [opentelemetry.md](opentelemetry.md).

## 3. HTTP API (any language)

Post batches of trace and span events to `/api/v1/ingest`. Events are idempotent upserts, so retries are safe. Full schema in [api.md](../api.md).

```bash
curl -X POST http://localhost:3000/api/v1/ingest \
  -H "Authorization: Bearer $AGENTPULSE_API_KEY" -H "Content-Type: application/json" \
  -d '{"batch":[{"type":"trace","body":{"id":"run-1","name":"nightly-report","agent":{"name":"Reporter"},"startedAt":1767225600000,"endedAt":1767225609000,"status":"success"}}]}'
```

## Tips

- Set `userId` and `sessionId` on traces to see spend per end user and search a conversation.
- Use `metadata` for IDs you want to search on later (ticket ID, tenant, prompt version), not for large payloads.
- Record provider-reported costs with `setCost` when you have them; otherwise configure model prices.
