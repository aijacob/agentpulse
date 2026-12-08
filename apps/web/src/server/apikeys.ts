import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { apiKeys } from "@agentpulse/database";
import { db } from "./db";
import { randomBase62, sha256 } from "./crypto";

export const API_KEY_PREFIX = "ap_live_";

/** 32 base62 characters ≈ 190 bits of entropy. */
export function generateApiKey(): { key: string; prefix: string; hash: string } {
  const key = API_KEY_PREFIX + randomBase62(32);
  return { key, prefix: key.slice(0, API_KEY_PREFIX.length + 6), hash: sha256(key) };
}

export interface ResolvedKey {
  id: string;
  projectId: string;
}

const lastUsedWrites = new Map<string, number>();

/** Looks up an API key by hash. Revoked and expired keys never resolve. */
export async function resolveApiKey(authorization: string | null): Promise<ResolvedKey | null> {
  if (!authorization) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  const key = match?.[1];
  if (!key || !key.startsWith(API_KEY_PREFIX) || key.length > 100) return null;
  const rows = await db
    .select({ id: apiKeys.id, projectId: apiKeys.projectId, expiresAt: apiKeys.expiresAt })
    .from(apiKeys)
    .where(and(eq(apiKeys.keyHash, sha256(key)), isNull(apiKeys.revokedAt)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return null;
  // Throttle last_used_at writes to once a minute per key.
  const now = Date.now();
  if ((lastUsedWrites.get(row.id) ?? 0) < now - 60_000) {
    lastUsedWrites.set(row.id, now);
    void db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, row.id)).catch(() => {});
  }
  return { id: row.id, projectId: row.projectId };
}
