import "server-only";
import { createDb, type DbHandle } from "@agentpulse/database";
import { env } from "./env";

const globalForDb = globalThis as unknown as { __agentpulseDb?: DbHandle };

function handle(): DbHandle {
  if (!globalForDb.__agentpulseDb) {
    globalForDb.__agentpulseDb = createDb(env().DATABASE_URL);
  }
  return globalForDb.__agentpulseDb;
}

/** Drizzle database. Created lazily so that builds never need a database. */
export const db = new Proxy({} as DbHandle["db"], {
  get(_target, prop) {
    const value = Reflect.get(handle().db, prop);
    return typeof value === "function" ? value.bind(handle().db) : value;
  },
});

export function rawSql(): DbHandle["sql"] {
  return handle().sql;
}
