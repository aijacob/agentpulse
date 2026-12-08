import { ingestEventSchema, type IngestEvent, type SpanType } from "@agentpulse/shared";

/**
 * Converts OTLP/HTTP JSON (`ExportTraceServiceRequest`) into AgentPulse events.
 *
 * Supported: OpenTelemetry GenAI semantic conventions (`gen_ai.*`), including
 * the older `gen_ai.usage.prompt_tokens` names, plus a few common extras
 * (`agentpulse.*`, `llm.*` from OpenInference). Protobuf encoding is not
 * supported in v0.1; configure exporters with `http/json`.
 */

type AnyValue = {
  stringValue?: string;
  intValue?: string | number;
  doubleValue?: number;
  boolValue?: boolean;
  arrayValue?: { values?: AnyValue[] };
  kvlistValue?: { values?: KeyValue[] };
};
type KeyValue = { key: string; value?: AnyValue };

interface OtlpSpan {
  traceId?: string;
  spanId?: string;
  parentSpanId?: string;
  name?: string;
  kind?: number;
  startTimeUnixNano?: string | number;
  endTimeUnixNano?: string | number;
  attributes?: KeyValue[];
  status?: { code?: number | string; message?: string };
  events?: { name?: string; timeUnixNano?: string | number; attributes?: KeyValue[] }[];
}

interface OtlpRequest {
  resourceSpans?: {
    resource?: { attributes?: KeyValue[] };
    scopeSpans?: { scope?: { name?: string; version?: string }; spans?: OtlpSpan[] }[];
  }[];
}

function anyValue(v: AnyValue | undefined): unknown {
  if (!v) return undefined;
  if (v.stringValue !== undefined) return v.stringValue;
  if (v.intValue !== undefined) return Number(v.intValue);
  if (v.doubleValue !== undefined) return v.doubleValue;
  if (v.boolValue !== undefined) return v.boolValue;
  if (v.arrayValue) return (v.arrayValue.values ?? []).map(anyValue);
  if (v.kvlistValue) return attrs(v.kvlistValue.values);
  return undefined;
}

function attrs(list: KeyValue[] | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const kv of list ?? []) out[kv.key] = anyValue(kv.value);
  return out;
}

const str = (v: unknown) => (typeof v === "string" && v.length ? v : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

function nanosToMs(value: string | number | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = typeof value === "string" ? BigInt(value) : BigInt(Math.trunc(value));
  if (n === 0n) return undefined;
  return Number(n / 1_000_000n);
}

/** OTLP JSON IDs are hex; some exporters send base64. Normalise to lowercase hex. */
export function normalizeOtlpId(id: string | undefined): string | undefined {
  if (!id) return undefined;
  if (/^[0-9a-f]+$/i.test(id)) return /^0+$/.test(id) ? undefined : id.toLowerCase();
  try {
    const hex = Buffer.from(id, "base64").toString("hex");
    return hex && !/^0+$/.test(hex) ? hex : undefined;
  } catch {
    return undefined;
  }
}

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return value;
    }
  }
  return value;
}

function spanType(a: Record<string, unknown>, name: string): SpanType {
  const explicit = str(a["agentpulse.span.type"]);
  if (explicit && ["agent", "llm", "tool", "function", "retrieval", "http", "custom"].includes(explicit)) return explicit as SpanType;
  const op = str(a["gen_ai.operation.name"]);
  if (op === "execute_tool" || a["gen_ai.tool.name"] !== undefined) return "tool";
  if (op === "invoke_agent" || op === "create_agent") return "agent";
  if (op === "embeddings" || a["db.vector.query"] !== undefined) return "retrieval";
  if (op || a["gen_ai.request.model"] !== undefined || a["gen_ai.system"] !== undefined) return "llm";
  const oiKind = str(a["openinference.span.kind"])?.toLowerCase();
  if (oiKind === "llm") return "llm";
  if (oiKind === "tool") return "tool";
  if (oiKind === "retriever" || oiKind === "embedding") return "retrieval";
  if (oiKind === "agent" || oiKind === "chain") return "agent";
  if (a["http.request.method"] !== undefined || a["http.method"] !== undefined) return "http";
  if (/retriev|search|vector/i.test(name)) return "retrieval";
  return "custom";
}

export interface OtlpConversion {
  events: IngestEvent[];
  rejected: number;
}

export function convertOtlp(body: unknown): OtlpConversion {
  const request = body as OtlpRequest;
  const raw: unknown[] = [];
  let rejected = 0;
  for (const rs of request?.resourceSpans ?? []) {
    const resource = attrs(rs.resource?.attributes);
    const serviceName = str(resource["service.name"]);
    const environment =
      str(resource["deployment.environment.name"]) ?? str(resource["deployment.environment"]) ?? "development";
    for (const ss of rs.scopeSpans ?? []) {
      for (const span of ss.spans ?? []) {
        const traceId = normalizeOtlpId(span.traceId);
        const spanId = normalizeOtlpId(span.spanId);
        const startedAt = nanosToMs(span.startTimeUnixNano);
        if (!traceId || !spanId || startedAt === undefined) {
          rejected++;
          continue;
        }
        const a = attrs(span.attributes);
        const name = span.name || "span";
        const type = spanType(a, name);
        const endedAt = nanosToMs(span.endTimeUnixNano);
        const statusCode = span.status?.code;
        const isError = statusCode === 2 || statusCode === "STATUS_CODE_ERROR";
        const exception = (span.events ?? []).find((e) => e.name === "exception");
        const exAttrs = attrs(exception?.attributes);
        const promptTokens = num(a["gen_ai.usage.input_tokens"]) ?? num(a["gen_ai.usage.prompt_tokens"]) ?? num(a["llm.token_count.prompt"]);
        const completionTokens =
          num(a["gen_ai.usage.output_tokens"]) ?? num(a["gen_ai.usage.completion_tokens"]) ?? num(a["llm.token_count.completion"]);
        const model = str(a["gen_ai.response.model"]) ?? str(a["gen_ai.request.model"]) ?? str(a["llm.model_name"]);
        const provider = str(a["gen_ai.provider.name"]) ?? str(a["gen_ai.system"]) ?? str(a["llm.provider"]);
        const input = a["gen_ai.prompt"] ?? a["gen_ai.input.messages"] ?? a["input.value"] ?? a["gen_ai.tool.call.arguments"];
        const output = a["gen_ai.completion"] ?? a["gen_ai.output.messages"] ?? a["output.value"] ?? a["gen_ai.tool.call.result"];
        const parentId = normalizeOtlpId(span.parentSpanId);
        const agentName = str(a["gen_ai.agent.name"]) ?? serviceName ?? "otel-service";
        const error = isError || exception
          ? {
              type: str(exAttrs["exception.type"]) ?? str(a["error.type"]) ?? "Error",
              message: str(exAttrs["exception.message"]) ?? span.status?.message ?? "Span ended with error status",
              stack: str(exAttrs["exception.stacktrace"]),
            }
          : undefined;
        const metadata: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(a)) {
          if (k.startsWith("gen_ai.prompt") || k.startsWith("gen_ai.completion") || k.endsWith("messages") || k === "input.value" || k === "output.value") continue;
          metadata[k] = v;
        }
        if (ss.scope?.name) metadata["otel.scope.name"] = ss.scope.name;

        raw.push({
          type: "span",
          body: {
            id: spanId,
            traceId,
            parentId: parentId ?? null,
            name: name.slice(0, 300),
            type,
            startedAt,
            endedAt,
            status: isError ? "error" : endedAt ? "ok" : "running",
            input: parseMaybeJson(input),
            output: parseMaybeJson(output),
            metadata,
            provider,
            model,
            usage: promptTokens !== undefined || completionTokens !== undefined ? { promptTokens, completionTokens } : undefined,
            costUsd: num(a["agentpulse.cost_usd"]),
            error,
          },
        });

        // The root span of a trace also defines the execution.
        if (!parentId) {
          raw.push({
            type: "trace",
            body: {
              id: traceId,
              name: name.slice(0, 300),
              agent: {
                name: agentName.slice(0, 200),
                environment: environment.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 32) || "development",
                framework: str(a["gen_ai.agent.framework"]) ?? "opentelemetry",
                model,
              },
              startedAt,
              endedAt,
              status: endedAt ? (isError ? "error" : "success") : "running",
              input: parseMaybeJson(input),
              output: parseMaybeJson(output),
              userId: str(a["user.id"]) ?? str(a["enduser.id"]),
              sessionId: str(a["session.id"]) ?? str(a["gen_ai.conversation.id"]),
              error,
            },
          });
        }
      }
    }
  }

  const events: IngestEvent[] = [];
  for (const item of raw) {
    const parsed = ingestEventSchema.safeParse(item);
    if (parsed.success) events.push(parsed.data);
    else rejected++;
  }
  return { events, rejected };
}
