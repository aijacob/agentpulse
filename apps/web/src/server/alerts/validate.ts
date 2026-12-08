import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { notificationChannels } from "@agentpulse/database";
import { db } from "../db";
import { badRequest } from "../http/respond";

/** Rejects channel IDs that do not belong to the project (prevents cross-project references). */
export async function assertChannelsInProject(projectId: string, channelIds: string[]) {
  if (!channelIds.length) return;
  const rows = await db
    .select({ id: notificationChannels.id })
    .from(notificationChannels)
    .where(and(eq(notificationChannels.projectId, projectId), inArray(notificationChannels.id, channelIds)));
  if (rows.length !== new Set(channelIds).size) throw badRequest("One or more notification channels do not exist in this project.");
}
