import { parseIngestBatch } from "@agentpulse/shared";
import { authenticateIngest } from "@/server/ingest/auth";
import { ingestBatch } from "@/server/ingest/pipeline";
import { ApiError, badRequest, handle, json, readBody } from "@/server/http/respond";
import { env } from "@/server/env";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/ingest
 * Native batch ingestion used by the AgentPulse SDKs. See docs/api.md.
 */
export const POST = handle(async (request: Request) => {
  let key;
  try {
    key = await authenticateIngest(request);
  } catch (error) {
    if (error instanceof ApiError && error.status === 429) {
      const retryAfter = (error as ApiError & { retryAfter?: number }).retryAfter ?? 60;
      return json({ error: { code: error.code, message: error.message } }, { status: 429, headers: { "Retry-After": String(retryAfter) } });
    }
    throw error;
  }
  const raw = await readBody(request, env().AGENTPULSE_MAX_BODY_BYTES);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
  const parsed = parseIngestBatch(body);
  if (!parsed.ok) throw badRequest(parsed.error);
  const { events, rejected, sdk } = parsed.value;
  if (events.length === 0) {
    return json({ accepted: 0, rejected }, { status: 400 });
  }
  const kind = sdk?.name?.startsWith("agentpulse") ? "sdk" : "http";
  await ingestBatch(key.projectId, events, { kind, name: sdk?.name ?? "http", version: sdk?.version });
  return json({ accepted: events.length, rejected }, { status: 200 });
});
