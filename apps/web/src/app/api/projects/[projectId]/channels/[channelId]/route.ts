import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { notificationChannels } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { handle, json, notFound, readJson } from "@/server/http/respond";
import { clientIp } from "@/server/http/guard";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ projectId: string; channelId: string }> };

export const PATCH = handle(async (request: Request, { params }: Ctx) => {
  const { projectId, channelId } = await params;
  const ctx = await apiProject(request, projectId, "manageAlerts");
  if (!/^[0-9a-f-]{36}$/i.test(channelId)) throw notFound();
  const input = await readJson(request, z.object({ enabled: z.boolean().optional(), name: z.string().trim().min(1).max(100).optional() }));
  const rows = await db
    .update(notificationChannels)
    .set(input)
    .where(and(eq(notificationChannels.id, channelId), eq(notificationChannels.projectId, ctx.project.id)))
    .returning({ id: notificationChannels.id });
  if (!rows[0]) throw notFound("Channel not found");
  return json({ ok: true });
});

export const DELETE = handle(async (request: Request, { params }: Ctx) => {
  const { projectId, channelId } = await params;
  const ctx = await apiProject(request, projectId, "manageAlerts");
  if (!/^[0-9a-f-]{36}$/i.test(channelId)) throw notFound();
  const rows = await db
    .delete(notificationChannels)
    .where(and(eq(notificationChannels.id, channelId), eq(notificationChannels.projectId, ctx.project.id)))
    .returning({ name: notificationChannels.name });
  if (!rows[0]) throw notFound("Channel not found");
  await audit({ orgId: ctx.project.orgId, projectId: ctx.project.id, actorUserId: ctx.user.id, action: "channel.deleted", target: rows[0].name, ip: clientIp(request) });
  return json({ ok: true });
});
