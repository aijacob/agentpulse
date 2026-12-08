import { apiProject } from "@/server/authz";
import { getTrace } from "@/server/queries/entities";
import { rawSql } from "@/server/db";
import { handle, json, notFound } from "@/server/http/respond";
import { clientIp } from "@/server/http/guard";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ projectId: string; traceId: string }> };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const { projectId, traceId } = await params;
  const ctx = await apiProject(request, projectId);
  const trace = await getTrace(ctx.project.id, decodeURIComponent(traceId));
  if (!trace) throw notFound("Trace not found");
  return json({ trace });
});

export const DELETE = handle(async (request: Request, { params }: Ctx) => {
  const { projectId, traceId: raw } = await params;
  const traceId = decodeURIComponent(raw);
  const ctx = await apiProject(request, projectId, "deleteData");
  const q = rawSql();
  const deleted = await q.begin(async (tx) => {
    await tx`delete from spans where project_id = ${ctx.project.id} and trace_id = ${traceId}`;
    const r = await tx`delete from traces where project_id = ${ctx.project.id} and id = ${traceId}`;
    return r.count;
  });
  if (!deleted) throw notFound("Trace not found");
  await audit({ orgId: ctx.project.orgId, projectId: ctx.project.id, actorUserId: ctx.user.id, action: "trace.deleted", target: traceId, ip: clientIp(request) });
  return json({ ok: true });
});
