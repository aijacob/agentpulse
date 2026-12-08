import { z } from "zod";
import { tz } from "@/server/sqltime";
import { resolveRange } from "@agentpulse/shared";
import { apiProject } from "@/server/authz";
import { listTraces } from "@/server/queries/entities";
import { rawSql } from "@/server/db";
import { handle, json, readJson } from "@/server/http/respond";
import { clientIp } from "@/server/http/guard";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ projectId: string }> };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId);
  const sp = new URL(request.url).searchParams;
  const range = resolveRange({ range: sp.get("range"), from: sp.get("from"), to: sp.get("to") });
  const result = await listTraces(ctx.project.id, range, {
    status: sp.get("status"),
    agentId: sp.get("agent"),
    environment: sp.get("env"),
    q: sp.get("q"),
    model: sp.get("model"),
    userId: sp.get("user"),
    minDurationMs: sp.get("minDuration") ? Number(sp.get("minDuration")) : null,
    cursor: sp.get("cursor"),
    limit: sp.get("limit") ? Number(sp.get("limit")) : 50,
  });
  return json(result);
});

const deleteBody = z.object({
  before: z.iso.datetime().optional(),
  all: z.literal(true).optional(),
});

/** Bulk-deletes traces older than a date, or every trace in the project. */
export const DELETE = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId, "deleteData");
  const input = await readJson(request, deleteBody);
  const q = rawSql();
  const cutoff = input.all ? null : input.before ? new Date(input.before) : null;
  if (!input.all && !cutoff) return json({ error: { code: "bad_request", message: "Pass `before` or `all: true`." } }, { status: 400 });
  const result = await q.begin(async (tx) => {
    await tx`delete from spans where project_id = ${ctx.project.id} ${cutoff ? tx`and started_at < ${tz(cutoff)}::timestamptz` : tx``}`;
    const traces = await tx`delete from traces where project_id = ${ctx.project.id} ${cutoff ? tx`and started_at < ${tz(cutoff)}::timestamptz` : tx``}`;
    if (input.all) await tx`delete from error_groups where project_id = ${ctx.project.id}`;
    return traces.count;
  });
  await audit({
    orgId: ctx.project.orgId,
    projectId: ctx.project.id,
    actorUserId: ctx.user.id,
    action: "traces.bulk_deleted",
    metadata: { before: input.before ?? null, all: input.all ?? false, count: result },
    ip: clientIp(request),
  });
  return json({ deleted: result });
});
