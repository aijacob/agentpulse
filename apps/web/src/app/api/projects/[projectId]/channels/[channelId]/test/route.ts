import { and, eq } from "drizzle-orm";
import { notificationChannels } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { handle, json, notFound } from "@/server/http/respond";
import { enqueueDeliveries, processDueDeliveries } from "@/server/notify/deliver";

type Ctx = { params: Promise<{ projectId: string; channelId: string }> };

/** Queues a test message and attempts it right away. The result shows up in the delivery log. */
export const POST = handle(async (request: Request, { params }: Ctx) => {
  const { projectId, channelId } = await params;
  const ctx = await apiProject(request, projectId, "manageAlerts");
  if (!/^[0-9a-f-]{36}$/i.test(channelId)) throw notFound();
  const [channel] = await db
    .select({ id: notificationChannels.id, enabled: notificationChannels.enabled })
    .from(notificationChannels)
    .where(and(eq(notificationChannels.id, channelId), eq(notificationChannels.projectId, ctx.project.id)));
  if (!channel) throw notFound("Channel not found");
  if (!channel.enabled) return json({ error: { code: "bad_request", message: "Enable the channel before testing it." } }, { status: 400 });
  await enqueueDeliveries(ctx.project.id, [channel.id], null, {
    event: "test",
    title: "Test notification from AgentPulse",
    text: `If you can read this, the channel works. Sent by ${ctx.user.name}.`,
    project: { id: ctx.project.id, name: ctx.project.name },
    timestamp: new Date().toISOString(),
  });
  await processDueDeliveries(10);
  return json({ ok: true });
});
