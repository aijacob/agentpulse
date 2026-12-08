import "server-only";

type Level = "debug" | "info" | "warn" | "error";

/**
 * Minimal structured logger. Never pass request bodies, headers or secrets in
 * `fields`: only identifiers and messages.
 */
function write(level: Level, message: string, fields?: Record<string, unknown>) {
  if (level === "debug" && process.env.AGENTPULSE_DEBUG !== "true") return;
  const line = JSON.stringify({ time: new Date().toISOString(), level, msg: message, ...fields });
  if (level === "error" || level === "warn") console.error(line);
  else console.log(line);
}

export const log = {
  debug: (m: string, f?: Record<string, unknown>) => write("debug", m, f),
  info: (m: string, f?: Record<string, unknown>) => write("info", m, f),
  warn: (m: string, f?: Record<string, unknown>) => write("warn", m, f),
  error: (m: string, f?: Record<string, unknown>) => write("error", m, f),
};

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
