import "server-only";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { z } from "zod";

const bool = (fallback: boolean) =>
  z
    .enum(["true", "false", "1", "0", "yes", "no"])
    .optional()
    .transform((v) => (v === undefined ? fallback : ["true", "1", "yes"].includes(v)));

const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  AGENTPULSE_SECRET: z.string().min(32, "AGENTPULSE_SECRET must be at least 32 characters").optional(),
  AGENTPULSE_DATA_DIR: z.string().default(".data"),
  APP_URL: z.url().optional(),
  AGENTPULSE_ALLOW_SIGNUP: z.enum(["first-user", "true", "false"]).default("first-user"),
  AGENTPULSE_WORKER: bool(true),
  AGENTPULSE_AUTO_MIGRATE: bool(true),
  MIGRATIONS_DIR: z.string().optional(),
  AGENTPULSE_MAX_BODY_BYTES: z.coerce.number().int().positive().default(1_048_576),
  AGENTPULSE_INGEST_RATE_LIMIT: z.coerce.number().int().positive().default(1200),
  AGENTPULSE_ALLOW_PRIVATE_WEBHOOKS: bool(false),
  AGENTPULSE_TRUST_PROXY: bool(false),
  SMTP_URL: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
});

export type Env = z.infer<typeof schema> & { secret: string };

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  // Treat empty variables (common with `${VAR:-}` in Compose files) as unset.
  const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v !== ""));
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const message = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid AgentPulse configuration:\n${message}`);
  }
  cached = { ...parsed.data, secret: parsed.data.AGENTPULSE_SECRET ?? loadOrCreateSecret(parsed.data.AGENTPULSE_DATA_DIR) };
  return cached;
}

/**
 * When no secret is configured, generate one on first start and persist it in
 * the data directory (a Docker volume in the default setup) with 0600
 * permissions, so `docker compose up` works without manual setup and
 * encrypted values survive restarts.
 */
function loadOrCreateSecret(dataDir: string): string {
  const file = path.resolve(dataDir, "secret.key");
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing.length >= 32) return existing;
  } catch {
    // Not created yet.
  }
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const secret = crypto.randomBytes(48).toString("base64url");
  try {
    fs.writeFileSync(file, secret, { mode: 0o600, flag: "wx" });
    return secret;
  } catch {
    // Another process created it first.
    return fs.readFileSync(file, "utf8").trim();
  }
}
