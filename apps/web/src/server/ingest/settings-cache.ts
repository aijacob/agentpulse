import "server-only";
import { eq } from "drizzle-orm";
import { modelPrices, projectSettings } from "@agentpulse/database";
import { DEFAULT_SENSITIVE_KEYS, type ModelPrice } from "@agentpulse/shared";
import { db } from "../db";

export interface IngestSettings {
  capturePayloads: boolean;
  redactSecrets: boolean;
  redactEmails: boolean;
  sensitiveKeys: string[];
  maxPayloadBytes: number;
  prices: ModelPrice[];
}

const TTL_MS = 30_000;
const cache = new Map<string, { value: IngestSettings; at: number }>();

export async function getIngestSettings(projectId: string): Promise<IngestSettings> {
  const hit = cache.get(projectId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const [settingsRows, priceRows] = await Promise.all([
    db.select().from(projectSettings).where(eq(projectSettings.projectId, projectId)).limit(1),
    db.select().from(modelPrices).where(eq(modelPrices.projectId, projectId)),
  ]);
  const s = settingsRows[0];
  const value: IngestSettings = {
    capturePayloads: s?.capturePayloads ?? true,
    redactSecrets: s?.redactSecrets ?? true,
    redactEmails: s?.redactEmails ?? false,
    sensitiveKeys: [...DEFAULT_SENSITIVE_KEYS, ...(s?.redactKeys ?? [])],
    maxPayloadBytes: s?.maxPayloadBytes ?? 32768,
    prices: priceRows.map((p) => ({ modelPattern: p.modelPattern, inputPerMTok: p.inputPerMTok, outputPerMTok: p.outputPerMTok })),
  };
  cache.set(projectId, { value, at: Date.now() });
  return value;
}

export function invalidateIngestSettings(projectId: string) {
  cache.delete(projectId);
}
