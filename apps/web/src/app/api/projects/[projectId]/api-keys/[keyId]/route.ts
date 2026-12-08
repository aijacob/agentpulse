import { and, eq, isNull } from "drizzle-orm";
import { apiKeys } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { handle, json, notFound } from "@/server/http/respond";
import { clientIp } from "@/server/http/guard";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ projectId: string; keyId: string }> };

/** Revokes a key immediately. Revoked keys stay listed for the audit trail. */
export const DELETE = handle(async (request: Request, { params }: Ctx) => {
  const { projectId, keyId } = await params;
  const ctx = await apiProject(request, projectId, "manageKeys");
  if (!/^[0-9a-f-]{36}$/i.test(keyId)) throw notFound();
  const rows = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.projectId, ctx.project.id), isNull(apiKeys.revokedAt)))
    .returning({ prefix: apiKeys.prefix });
  if (!rows[0]) throw notFound("Key not found or already revoked");
  await audit({ orgId: ctx.project.orgId, projectId: ctx.project.id, actorUserId: ctx.user.id, action: "api_key.revoked", target: rows[0].prefix, ip: clientIp(request) });
  return json({ ok: true });
});
