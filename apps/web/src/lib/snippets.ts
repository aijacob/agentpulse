export function snippets(endpoint: string, apiKey = "ap_live_…") {
  return {
    envFile: `AGENTPULSE_API_KEY=${apiKey}\nAGENTPULSE_ENDPOINT=${endpoint}`,
    tsInstall:
      "Not on npm yet: build and pack it from github.com/aijacob/agentpulse (packages/sdk-typescript/README.md)",
    ts: `import { AgentPulse } from "@agentpulse/sdk";

const pulse = new AgentPulse({
  apiKey: process.env.AGENTPULSE_API_KEY,
  endpoint: process.env.AGENTPULSE_ENDPOINT, // ${endpoint}
});

const agent = pulse.agent({ name: "Customer support agent", framework: "custom" });

const answer = await agent.trace(async (trace) => {
  return trace.withSpan({ name: "draft-reply", type: "llm", model: "gpt-4o-mini", provider: "openai" }, async (span) => {
    const reply = "Your order ships tomorrow."; // call your model here
    span.setUsage({ promptTokens: 412, completionTokens: 38 });
    return reply;
  });
}, { name: "handle-ticket", input: { ticket: "Where is my order?" } });

await pulse.shutdown(); // flush before the process exits`,
    tsOpenAI: `import OpenAI from "openai";
import { AgentPulse } from "@agentpulse/sdk";
import { observeOpenAI } from "@agentpulse/sdk/openai";

const pulse = new AgentPulse({ apiKey: process.env.AGENTPULSE_API_KEY, endpoint: "${endpoint}" });
const openai = observeOpenAI(new OpenAI(), pulse);
const agent = pulse.agent({ name: "Support agent", framework: "openai" });

await agent.trace(async () => {
  // Every chat.completions.create and responses.create call becomes an LLM span
  // with model, token usage, latency and errors.
  await openai.chat.completions.create({ model: "gpt-4o-mini", messages: [{ role: "user", content: "Hi" }] });
});`,
    tsAnthropic: `import Anthropic from "@anthropic-ai/sdk";
import { observeAnthropic } from "@agentpulse/sdk/anthropic";

const anthropic = observeAnthropic(new Anthropic(), pulse);
// anthropic.messages.create(...) calls are now recorded as LLM spans.`,
    pyInstall:
      'pip install "agentpulse @ git+https://github.com/aijacob/agentpulse#subdirectory=sdks/python"',
    py: `from agentpulse import AgentPulse

pulse = AgentPulse()  # reads AGENTPULSE_API_KEY and AGENTPULSE_ENDPOINT (${endpoint})
agent = pulse.agent("Customer support agent", framework="custom")

with agent.trace("handle-ticket", input={"ticket": "Where is my order?"}) as trace:
    with trace.span("draft-reply", type="llm", model="gpt-4o-mini", provider="openai") as span:
        reply = "Your order ships tomorrow."  # call your model here
        span.set_usage(prompt_tokens=412, completion_tokens=38)
        span.set_output(reply)
    trace.set_output(reply)

pulse.shutdown()  # flush before the process exits`,
    pyDecorator: `@agent.observe()                 # becomes the trace
async def handle(ticket: str) -> str:
    docs = await search(ticket)  # nested @pulse.observe(type="retrieval") calls become spans
    return await answer(ticket, docs)`,
    pyOpenAI: `from openai import OpenAI
from agentpulse.integrations.openai import observe_openai

client = observe_openai(OpenAI(), pulse)
with agent.trace("chat"):
    client.chat.completions.create(model="gpt-4o-mini", messages=[{"role": "user", "content": "Hi"}])`,
    pyAnthropic: `from anthropic import Anthropic
from agentpulse.integrations.anthropic import observe_anthropic

client = observe_anthropic(Anthropic(), pulse)`,
    pyLangChain: `from agentpulse.integrations.langchain import AgentPulseCallbackHandler

handler = AgentPulseCallbackHandler(agent)   # agent = pulse.agent("RAG bot", framework="langchain")
chain.invoke({"question": "..."}, config={"callbacks": [handler]})`,
    otel: `# Any OpenTelemetry SDK, using the GenAI semantic conventions
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=${endpoint}/api/v1/otlp/v1/traces
OTEL_EXPORTER_OTLP_TRACES_PROTOCOL=http/json
OTEL_EXPORTER_OTLP_TRACES_HEADERS="Authorization=Bearer ${apiKey}"
OTEL_SERVICE_NAME=my-agent`,
    curl: `curl -X POST ${endpoint}/api/v1/ingest \\
  -H "Authorization: Bearer ${apiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "batch": [
      { "type": "trace", "body": { "id": "trace-1", "name": "hello", "agent": { "name": "curl agent" },
        "startedAt": 1767225600000, "endedAt": 1767225601200, "status": "success" } },
      { "type": "span", "body": { "id": "span-1", "traceId": "trace-1", "name": "call model", "type": "llm",
        "model": "gpt-4o-mini", "startedAt": 1767225600100, "endedAt": 1767225601100,
        "usage": { "promptTokens": 120, "completionTokens": 40 } } }
    ]
  }'`,
  };
}
