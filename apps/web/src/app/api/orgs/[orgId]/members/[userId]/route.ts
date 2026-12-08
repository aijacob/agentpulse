import { z } from "zod";
import { and, count, eq } from "drizzle-orm";
import { ROLES, memberships, sessions } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiOrgRole, roleAtLeast } from "@/server/authz";
import { badRequest, forbidden, handle, json, notFound, readJson } from "@/server/http/respond";
import { clientIp } from "@/server/http/guard";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ orgId: string; userId: string }> };

async function target(orgId: string, userId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw notFound();
  const [m] = await db.select().from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.userId, userId)));
  if (!m) throw notFound("Member not found");
  return m;
}

async function ownerCount(orgId: string) {
  const [row] = await db.select({ n: count() }).from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.role, "owner")));
  return row?.n ?? 0;
}

/**
 * Changes a member's role. Admins manage viewers and members; only owners can
 * grant or remove admin and owner roles. The last owner cannot be demoted.
 */
export const PATCH = handle(async (request: Request, { params }: Ctx) => {
  const { orgId, userId } = await params;
  const actor = await apiOrgRole(request, orgId, "admin");
  const member = await target(orgId, userId);
  const input = await readJson(request, z.object({ role: z.enum(ROLES) }));
  const touchesPrivileged = roleAtLeast(member.role, "admin") || roleAtLeast(input.role, "admin");
  if (touchesPrivileged && actor.role !== "owner") throw forbidden("Only owners can change admin and owner roles.");
  if (member.role === "owner" && input.role !== "owner" && (await ownerCount(orgId)) <= 1) throw badRequest("An organization needs at least one owner.");
  await db.update(memberships).set({ role: input.role }).where(and(eq(memberships.orgId, orgId), eq(memberships.userId, userId)));
  await audit({ orgId, actorUserId: actor.user.id, action: "member.role_changed", target: userId, metadata: { from: member.role, to: input.role }, ip: clientIp(request) });
  return json({ ok: true });
});

export const DELETE = handle(async (request: Request, { params }: Ctx) => {
  const { orgId, userId } = await params;
  const actor = await apiOrgRole(request, orgId, "viewer");
  const member = await target(orgId, userId);
  const self = actor.user.id === userId;
  if (!self) {
    if (!roleAtLeast(actor.role, "admin")) throw forbidden();
    if (roleAtLeast(member.role, "admin") && actor.role !== "owner") throw forbidden("Only owners can remove admins and owners.");
  }
  if (member.role === "owner" && (await ownerCount(orgId)) <= 1) throw badRequest("An organization needs at least one owner.");
  await db.delete(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.userId, userId)));
  if (!self) {
    // Ending sessions makes removal take effect immediately for open tabs.
    await db.delete(sessions).where(eq(sessions.userId, userId));
  }
  await audit({ orgId, actorUserId: actor.user.id, action: self ? "member.left" : "member.removed", target: userId, ip: clientIp(request) });
  return json({ ok: true });
});
