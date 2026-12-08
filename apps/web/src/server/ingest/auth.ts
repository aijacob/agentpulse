import "server-only";
import { resolveApiKey, type ResolvedKey } from "../apikeys";
import { env } from "../env";
import { ApiError, unauthorized } from "../http/respond";
import { limiter } from "../http/ratelimit";

/** Authenticates an ingestion request and applies the per-key rate limit. */
export async function authenticateIngest(request: Request): Promise<ResolvedKey> {
  const key = await resolveApiKey(request.headers.get("authorization"));
  if (!key) throw unauthorized("Missing, invalid, expired or revoked API key");
  const result = limiter("ingest", env().AGENTPULSE_INGEST_RATE_LIMIT, 60_000).check(key.id);
  if (!result.allowed) {
    const error = new ApiError(429, "Rate limit exceeded, retry later", "rate_limited");
    (error as ApiError & { retryAfter?: number }).retryAfter = result.retryAfterSec;
    throw error;
  }
  return key;
}
