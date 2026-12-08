import { z } from "zod";
import { eq } from "drizzle-orm";
import { projects } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { badRequest, handle, json, readJson } from "@/server/http/respond";
import { clientIp } from "@/server/http/guard";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ projectId: string }> };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId);
  return json({ project: ctx.project, role: ctx.role });
});

export const PATCH = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId, "manageSettings");
  const input = await readJson(request, z.object({ name: z.string().trim().min(1).max(100) }));
  await db.update(projects).set({ name: input.name }).where(eq(projects.id, ctx.project.id));
  await audit({ orgId: ctx.project.orgId, projectId: ctx.project.id, actorUserId: ctx.user.id, action: "project.renamed", target: input.name, ip: clientIp(request) });
  return json({ ok: true });
});

/** Deletes a project and all of its data. Requires typing the project name. */
export const DELETE = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId, "manageProjects");
  const input = await readJson(request, z.object({ confirmName: z.string() }));
  if (input.confirmName !== ctx.project.name) throw badRequest("Type the project name exactly to confirm.");
  await db.delete(projects).where(eq(projects.id, ctx.project.id));
  await audit({ orgId: ctx.project.orgId, actorUserId: ctx.user.id, action: "project.deleted", target: ctx.project.name, ip: clientIp(request) });
  return json({ ok: true });
});
