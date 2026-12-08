import "server-only";
import { auditLogs } from "@agentpulse/database";
import { db } from "./db";
import { errorMessage, log } from "./log";

export interface AuditEntry {
  orgId?: string | null;
  projectId?: string | null;
  actorUserId?: string | null;
  action: string;
  target?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
}

/**
 * Records a sensitive action. Audit failures are logged but never block the
 * action itself, because the action has already happened by the time we log it.
 */
export async function audit(entry: AuditEntry) {
  try {
    await db.insert(auditLogs).values({
      orgId: entry.orgId ?? null,
      projectId: entry.projectId ?? null,
      actorUserId: entry.actorUserId ?? null,
      action: entry.action,
      target: entry.target ?? null,
      metadata: entry.metadata ?? null,
      ip: entry.ip ?? null,
    });
  } catch (error) {
    log.error("Failed to write audit log", { action: entry.action, error: errorMessage(error) });
  }
}
