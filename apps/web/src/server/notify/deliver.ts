import "server-only";
import { and, eq, inArray, lte } from "drizzle-orm";
import { notificationChannels, notificationDeliveries } from "@agentpulse/database";
import { db } from "../db";
import { decryptJson } from "../crypto";
import { errorMessage, log } from "../log";
import { sendNotification, type NotificationPayload } from "./senders";
import type { ChannelConfig } from "./channels";

/** Minutes to wait before each retry. After the last one a delivery is marked failed. */
export const RETRY_SCHEDULE_MINUTES = [1, 5, 15, 60, 240];

export function nextAttemptDelayMs(attempts: number): number | null {
  const minutes = RETRY_SCHEDULE_MINUTES[attempts - 1];
  return minutes === undefined ? null : minutes * 60_000;
}

export async function enqueueDeliveries(projectId: string, channelIds: string[], alertEventId: string | null, payload: NotificationPayload) {
  if (!channelIds.length) return;
  const channels = await db
    .select({ id: notificationChannels.id })
    .from(notificationChannels)
    .where(and(eq(notificationChannels.projectId, projectId), inArray(notificationChannels.id, channelIds), eq(notificationChannels.enabled, true)));
  if (!channels.length) return;
  await db.insert(notificationDeliveries).values(channels.map((c) => ({ projectId, channelId: c.id, alertEventId, payload })));
}

/** Sends due deliveries. Each one is attempted at most once per call. */
export async function processDueDeliveries(limit = 50): Promise<number> {
  const due = await db
    .select({ delivery: notificationDeliveries, channel: notificationChannels })
    .from(notificationDeliveries)
    .innerJoin(notificationChannels, eq(notificationChannels.id, notificationDeliveries.channelId))
    .where(and(eq(notificationDeliveries.status, "pending"), lte(notificationDeliveries.nextAttemptAt, new Date())))
    .orderBy(notificationDeliveries.nextAttemptAt)
    .limit(limit);

  for (const { delivery, channel } of due) {
    const attempts = delivery.attempts + 1;
    let result: { ok: boolean; status: number | null; error?: string };
    try {
      const config = decryptJson<ChannelConfig["config"]>(channel.configEncrypted);
      result = await sendNotification({ type: channel.type, config } as ChannelConfig, delivery.payload as NotificationPayload);
    } catch (error) {
      result = { ok: false, status: null, error: errorMessage(error) };
    }
    const delay = nextAttemptDelayMs(attempts);
    await db
      .update(notificationDeliveries)
      .set({
        attempts,
        responseStatus: result.status,
        lastError: result.ok ? null : (result.error ?? "Unknown error").slice(0, 1000),
        status: result.ok ? "success" : delay === null ? "failed" : "pending",
        deliveredAt: result.ok ? new Date() : null,
        nextAttemptAt: result.ok || delay === null ? delivery.nextAttemptAt : new Date(Date.now() + delay),
      })
      .where(eq(notificationDeliveries.id, delivery.id));
    if (!result.ok) log.warn("Notification delivery failed", { deliveryId: delivery.id, channelType: channel.type, attempts, error: result.error });
  }
  return due.length;
}
