import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { errorGroups } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { getErrorGroup } from "@/server/queries/entities";
import { handle, json, notFound, readJson } from "@/server/http/respond";

type Ctx = { params: Promise<{ projectId: string; groupId: string }> };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const { projectId, groupId } = await params;
  const ctx = await apiProject(request, projectId);
  const group = await getErrorGroup(ctx.project.id, groupId);
  if (!group) throw notFound("Error group not found");
  return json({ group });
});

export const PATCH = handle(async (request: Request, { params }: Ctx) => {
  const { projectId, groupId } = await params;
  const ctx = await apiProject(request, projectId, "manageAlerts");
  if (!/^[0-9a-f-]{36}$/i.test(groupId)) throw notFound();
  const input = await readJson(request, z.object({ status: z.enum(["open", "resolved", "ignored"]) }));
  const rows = await db
    .update(errorGroups)
    .set({ status: input.status })
    .where(and(eq(errorGroups.id, groupId), eq(errorGroups.projectId, ctx.project.id)))
    .returning({ id: errorGroups.id });
  if (!rows[0]) throw notFound("Error group not found");
  return json({ ok: true });
});
