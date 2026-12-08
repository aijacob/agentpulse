import { rawSql } from "@/server/db";
import { json } from "@/server/http/respond";

export const dynamic = "force-dynamic";

/** Liveness and database readiness. Used by the Docker health check. */
export async function GET() {
  try {
    await rawSql()`select 1`;
    return json({ status: "ok" });
  } catch {
    return json({ status: "error", database: "unreachable" }, { status: 503 });
  }
}
