import { z } from "zod";
import { eq } from "drizzle-orm";
import { projectSettings } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { handle, json, readJson } from "@/server/http/respond";
import { clientIp } from "@/server/http/guard";
import { audit } from "@/server/audit";
import { invalidateIngestSettings } from "@/server/ingest/settings-cache";

type Ctx = { params: Promise<{ projectId: string }> };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId);
  const [settings] = await db.select().from(projectSettings).where(eq(projectSettings.projectId, ctx.project.id));
  return json({ settings });
});

const body = z.object({
  capturePayloads: z.boolean().optional(),
  redactSecrets: z.boolean().optional(),
  redactEmails: z.boolean().optional(),
  redactKeys: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
  retentionDays: z.number().int().min(1).max(3650).optional(),
  maxPayloadBytes: z.number().int().min(1024).max(1_048_576).optional(),
});

export const PATCH = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId, "manageSettings");
  const input = await readJson(request, body);
  await db
    .insert(projectSettings)
    .values({ projectId: ctx.project.id, ...input })
    .onConflictDoUpdate({ target: projectSettings.projectId, set: { ...input, updatedAt: new Date() } });
  invalidateIngestSettings(ctx.project.id);
  await audit({ orgId: ctx.project.orgId, projectId: ctx.project.id, actorUserId: ctx.user.id, action: "project.privacy_settings_changed", metadata: input, ip: clientIp(request) });
  return json({ ok: true });
});
