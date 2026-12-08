import { desc, eq } from "drizzle-orm";
import { notificationChannels, notificationDeliveries } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { handle, json } from "@/server/http/respond";

type Ctx = { params: Promise<{ projectId: string }> };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId);
  const rows = await db
    .select({
      id: notificationDeliveries.id,
      status: notificationDeliveries.status,
      attempts: notificationDeliveries.attempts,
      responseStatus: notificationDeliveries.responseStatus,
      lastError: notificationDeliveries.lastError,
      nextAttemptAt: notificationDeliveries.nextAttemptAt,
      deliveredAt: notificationDeliveries.deliveredAt,
      createdAt: notificationDeliveries.createdAt,
      channelName: notificationChannels.name,
      channelType: notificationChannels.type,
    })
    .from(notificationDeliveries)
    .innerJoin(notificationChannels, eq(notificationChannels.id, notificationDeliveries.channelId))
    .where(eq(notificationDeliveries.projectId, ctx.project.id))
    .orderBy(desc(notificationDeliveries.createdAt))
    .limit(100);
  return json({ deliveries: rows });
});
