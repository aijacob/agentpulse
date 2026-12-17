# Monitor Anthropic Claude calls with AgentPulse

Record every Anthropic Messages API call as an LLM span with model, tokens, latency, stop reason, errors and, optionally, the content. Cache reads and cache writes are counted as input tokens, and cache reads are also kept in span metadata.

## TypeScript

```ts
import Anthropic from "@anthropic-ai/sdk";
import { AgentPulse } from "@aijacob/agentpulse";
import { observeAnthropic } from "@aijacob/agentpulse/anthropic";

const pulse = new AgentPulse();
const anthropic = observeAnthropic(new Anthropic(), pulse);
const agent = pulse.agent({ name: "Research assistant", framework: "anthropic" });

await agent.trace(() =>
  anthropic.messages.create({
    model: "your-claude-model",
    max_tokens: 1024,
    messages: [{ role: "user", content: "Summarise the Q3 churn report." }],
  }),
);
```

## Python

```python
from anthropic import Anthropic   # or AsyncAnthropic
from agentpulse import AgentPulse
from agentpulse.integrations.anthropic import observe_anthropic

pulse = AgentPulse()
client = observe_anthropic(Anthropic(), pulse)

with pulse.agent("Research assistant").trace("summarise"):
    client.messages.create(model="your-claude-model", max_tokens=1024, messages=[{"role": "user", "content": "..."}])
```

`messages.create` is wrapped, including `stream=True`: token usage is read from the `message_start` and `message_delta` events and the span ends when the stream finishes.

## Options

`provider` (default `anthropic`) and `capturePayloads` / `capture_payloads` (default `true`).

## Tool use

Model calls are recorded automatically. Record your own tool executions as spans so the timeline shows the whole loop:

```ts
await trace.withSpan({ name: "get_weather", type: "tool", input: toolInput }, () => getWeather(toolInput));
```
