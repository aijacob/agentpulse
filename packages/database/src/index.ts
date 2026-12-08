import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export * from "./schema";
export { schema };

export type Database = PostgresJsDatabase<typeof schema>;

export interface DbHandle {
  db: Database;
  sql: postgres.Sql;
}

/**
 * Creates two connection pools: one owned by Drizzle, and one for raw SQL.
 * Drizzle replaces the driver's timestamp parsers on the client it is given,
 * so raw queries get their own client and keep native Date handling.
 */
export function createDb(url: string, options: { max?: number } = {}): DbHandle {
  const base = {
    idle_timeout: 30,
    connect_timeout: 10,
    onnotice: () => {},
    // Type parameters from their JavaScript values (Date as timestamptz and so
    // on). All AgentPulse time columns are timestamptz, so this is unambiguous.
    infer: true,
  } as const;
  const drizzleClient = postgres(url, { ...base, max: Math.max(2, Math.floor((options.max ?? 10) / 2)) });
  const sql = postgres(url, { ...base, max: options.max ?? 10 });
  return { db: drizzle(drizzleClient, { schema }), sql };
}
