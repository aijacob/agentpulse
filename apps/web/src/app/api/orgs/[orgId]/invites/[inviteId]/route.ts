import { and, eq } from "drizzle-orm";
import { invites } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiOrgRole } from "@/server/authz";
import { handle, json, notFound } from "@/server/http/respond";

type Ctx = { params: Promise<{ orgId: string; inviteId: string }> };

export const DELETE = handle(async (request: Request, { params }: Ctx) => {
  const { orgId, inviteId } = await params;
  await apiOrgRole(request, orgId, "admin");
  if (!/^[0-9a-f-]{36}$/i.test(inviteId)) throw notFound();
  const rows = await db.delete(invites).where(and(eq(invites.id, inviteId), eq(invites.orgId, orgId))).returning({ id: invites.id });
  if (!rows[0]) throw notFound("Invite not found");
  return json({ ok: true });
});
