import { authenticateIngest } from "@/server/ingest/auth";
import { convertOtlp } from "@/server/ingest/otlp";
import { ingestBatch } from "@/server/ingest/pipeline";
import { ApiError, badRequest, handle, json, readBody } from "@/server/http/respond";
import { env } from "@/server/env";
import { MAX_BATCH_EVENTS } from "@agentpulse/shared";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/otlp/v1/traces
 * OTLP/HTTP with JSON encoding. Point an OpenTelemetry exporter at
 * `<AgentPulse URL>/api/v1/otlp` with header `Authorization: Bearer <key>`.
 */
export const POST = handle(async (request: Request) => {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("json")) {
    throw new ApiError(415, "Only OTLP/HTTP JSON is supported. Set the exporter protocol to http/json.", "unsupported_media_type");
  }
  const key = await authenticateIngest(request);
  const raw = await readBody(request, env().AGENTPULSE_MAX_BODY_BYTES);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
  const { events, rejected } = convertOtlp(body);
  for (let i = 0; i < events.length; i += MAX_BATCH_EVENTS) {
    await ingestBatch(key.projectId, events.slice(i, i + MAX_BATCH_EVENTS), { kind: "otlp", name: "opentelemetry" });
  }
  if (rejected > 0) {
    return json({ partialSuccess: { rejectedSpans: rejected, errorMessage: "Some spans were missing IDs or timestamps" } });
  }
  return json({});
});
