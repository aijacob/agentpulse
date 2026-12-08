import path from "node:path";
import postgres from "postgres";
import { runMigrations } from "@agentpulse/database/migrate";

/**
 * Integration tests run against a real PostgreSQL database. Point
 * TEST_DATABASE_URL at a disposable database; it is wiped before the run.
 */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://agentpulse:agentpulse@localhost:5432/agentpulse_test";
  process.env.DATABASE_URL = url;
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  await sql`drop schema if exists public cascade`;
  await sql`drop schema if exists drizzle cascade`;
  await sql`create schema public`;
  await sql.end();
  await runMigrations(url, path.resolve(import.meta.dirname, "../../../packages/database/drizzle"));
}
