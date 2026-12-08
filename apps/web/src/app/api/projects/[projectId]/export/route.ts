import { resolveRange } from "@agentpulse/shared";
import { tz } from "@/server/sqltime";
import { apiProject } from "@/server/authz";
import { rawSql } from "@/server/db";
import { handle } from "@/server/http/respond";
import { clientIp } from "@/server/http/guard";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Streams traces with their spans as newline-delimited JSON. Admin only,
 * because exports contain the captured payloads.
 */
export const GET = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId, "exportData");
  const sp = new URL(request.url).searchParams;
  const range = resolveRange({ range: sp.get("range") ?? "30d", from: sp.get("from"), to: sp.get("to") });
  await audit({
    orgId: ctx.project.orgId,
    projectId: ctx.project.id,
    actorUserId: ctx.user.id,
    action: "data.exported",
    metadata: { from: range.from.toISOString(), to: range.to.toISOString() },
    ip: clientIp(request),
  });
  const q = rawSql();
  const projectId = ctx.project.id;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const cursor = q`
          select t.*, coalesce((select json_agg(s order by s.started_at) from spans s where s.project_id = t.project_id and s.trace_id = t.id), '[]') as spans
          from traces t where t.project_id = ${projectId} and t.started_at >= ${tz(range.from)}::timestamptz and t.started_at < ${tz(range.to)}::timestamptz
          order by t.started_at`.cursor(100);
        for await (const rows of cursor) {
          for (const row of rows) {
            const { project_id: _omit, ...rest } = row as Record<string, unknown>;
            controller.enqueue(encoder.encode(JSON.stringify(rest) + "\n"));
          }
        }
        controller.close();
      } catch (error) {
        controller.error(error);
      }
    },
  });
  const filename = `agentpulse-export-${range.from.toISOString().slice(0, 10)}-${range.to.toISOString().slice(0, 10)}.ndjson`;
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
});
