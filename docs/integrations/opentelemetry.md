# Send OpenTelemetry GenAI traces to AgentPulse

AgentPulse accepts OTLP/HTTP with JSON encoding at `/api/v1/otlp/v1/traces`. Spans that follow the [OpenTelemetry GenAI semantic conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/) become LLM, tool and agent spans automatically, so any instrumentation that emits `gen_ai.*` attributes works without the AgentPulse SDKs.

## Configure the exporter

```bash
export OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://localhost:3000/api/v1/otlp/v1/traces
export OTEL_EXPORTER_OTLP_TRACES_PROTOCOL=http/json
export OTEL_EXPORTER_OTLP_TRACES_HEADERS="Authorization=Bearer ap_live_..."
export OTEL_SERVICE_NAME=my-agent
export OTEL_RESOURCE_ATTRIBUTES=deployment.environment.name=production
```

Protobuf (`http/protobuf`) and gRPC are not supported directly yet and return `415`; use the Collector route below for exporters that only speak protobuf.

## Node.js: export directly

The OpenTelemetry JavaScript HTTP exporter sends JSON, so it can talk to AgentPulse directly:

```ts
import { NodeSDK } from "@opentelemetry/sdk-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";

const sdk = new NodeSDK({
  serviceName: "my-agent",
  traceExporter: new OTLPTraceExporter({
    url: "http://localhost:3000/api/v1/otlp/v1/traces",
    headers: { Authorization: `Bearer ${process.env.AGENTPULSE_API_KEY}` },
  }),
});
sdk.start();
```

Any GenAI instrumentation you add (or `gen_ai.*` attributes you set yourself) then shows up as LLM, tool and agent spans.

## Python and other languages: through the Collector

The Python OTLP HTTP exporter only sends protobuf. Route it through an [OpenTelemetry Collector](https://opentelemetry.io/docs/collector/) that re-encodes to JSON:

```yaml
# otel-collector.yaml
receivers:
  otlp:
    protocols:
      http:
      grpc:
exporters:
  otlphttp/agentpulse:
    traces_endpoint: http://agentpulse:3000/api/v1/otlp/v1/traces
    encoding: json
    headers:
      Authorization: "Bearer ${env:AGENTPULSE_API_KEY}"
service:
  pipelines:
    traces:
      receivers: [otlp]
      exporters: [otlphttp/agentpulse]
```

Your application then exports to the Collector as usual (`OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4318`).

Setting GenAI attributes by hand, in Python:

```python
with tracer.start_as_current_span("chat gpt-4o-mini") as span:
    span.set_attribute("gen_ai.operation.name", "chat")
    span.set_attribute("gen_ai.system", "openai")
    span.set_attribute("gen_ai.request.model", "gpt-4o-mini")
    span.set_attribute("gen_ai.usage.input_tokens", 321)
    span.set_attribute("gen_ai.usage.output_tokens", 45)
```

## Attribute mapping

| OpenTelemetry | AgentPulse |
| --- | --- |
| Root span | Trace, attributed to an agent named by `gen_ai.agent.name` or `service.name` |
| `deployment.environment.name` | Agent environment |
| `gen_ai.operation.name`: `execute_tool` or a `gen_ai.tool.name` attribute | `tool` span |
| `gen_ai.operation.name`: `invoke_agent`, `create_agent` | `agent` span |
| `gen_ai.operation.name`: `embeddings` | `retrieval` span |
| Other `gen_ai.*` spans | `llm` span |
| `gen_ai.provider.name`, `gen_ai.system` | Provider |
| `gen_ai.response.model`, `gen_ai.request.model` | Model |
| `gen_ai.usage.input_tokens` / `output_tokens` (or `prompt_tokens` / `completion_tokens`) | Token usage |
| Status `ERROR`, `exception` event | Error with type, message and stack trace |
| OpenInference `openinference.span.kind`, `llm.*`, `input.value`, `output.value` | Also understood |
| `agentpulse.span.type`, `agentpulse.cost_usd` | Explicit overrides |

All other attributes are kept as span metadata, after redaction.
