import crypto from "node:crypto";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { CHANNEL_TYPES, notificationChannels } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { encryptJson } from "@/server/crypto";
import { handle, json, readJson } from "@/server/http/respond";
import { channelConfigSchemas, previewConfig } from "@/server/notify/channels";
import { clientIp } from "@/server/http/guard";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ projectId: string }> };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId);
  const channels = await db
    .select({
      id: notificationChannels.id,
      name: notificationChannels.name,
      type: notificationChannels.type,
      configPreview: notificationChannels.configPreview,
      enabled: notificationChannels.enabled,
      createdAt: notificationChannels.createdAt,
    })
    .from(notificationChannels)
    .where(eq(notificationChannels.projectId, ctx.project.id))
    .orderBy(desc(notificationChannels.createdAt));
  return json({ channels });
});

const body = z.object({
  name: z.string().trim().min(1).max(100),
  type: z.enum(CHANNEL_TYPES),
  config: z.record(z.string(), z.unknown()),
});

/**
 * Creates a channel. Its config is encrypted at rest. Webhook channels get a
 * signing secret that is returned once, here, and never shown again.
 */
export const POST = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId, "manageAlerts");
  const input = await readJson(request, body);
  const config: Record<string, unknown> = channelConfigSchemas[input.type].parse(input.config);
  let signingSecret: string | undefined;
  if (input.type === "webhook") {
    signingSecret = `whsec_${crypto.randomBytes(24).toString("base64url")}`;
    config.signingSecret = signingSecret;
  }
  const [row] = await db
    .insert(notificationChannels)
    .values({
      projectId: ctx.project.id,
      name: input.name,
      type: input.type,
      configEncrypted: encryptJson(config),
      configPreview: previewConfig(input.type, config),
    })
    .returning({ id: notificationChannels.id });
  await audit({ orgId: ctx.project.orgId, projectId: ctx.project.id, actorUserId: ctx.user.id, action: "channel.created", target: input.name, metadata: { type: input.type }, ip: clientIp(request) });
  return json({ id: row?.id, signingSecret }, { status: 201 });
});
