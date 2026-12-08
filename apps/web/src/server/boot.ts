import path from "node:path";
import fs from "node:fs";
import { runMigrations } from "@agentpulse/database/migrate";
import { env } from "./env";
import { errorMessage, log } from "./log";

function migrationsDir(): string {
  const configured = env().MIGRATIONS_DIR;
  if (configured) return path.resolve(configured);
  const candidates = [path.resolve(process.cwd(), "../../packages/database/drizzle"), path.resolve(process.cwd(), "packages/database/drizzle")];
  return candidates.find((c) => fs.existsSync(c)) ?? candidates[0]!;
}

export async function boot() {
  const config = env();
  if (config.AGENTPULSE_AUTO_MIGRATE) {
    try {
      await runMigrations(config.DATABASE_URL, migrationsDir());
      log.info("Database migrations are up to date");
    } catch (error) {
      log.error("Database migration failed", { error: errorMessage(error) });
      throw error;
    }
  }
  if (config.AGENTPULSE_WORKER && process.env.NEXT_PHASE !== "phase-production-build") {
    const { startWorker } = await import("./worker");
    startWorker();
  }
}
