import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { invites, memberships, users } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiOrgRole } from "@/server/authz";
import { handle, json } from "@/server/http/respond";

type Ctx = { params: Promise<{ orgId: string }> };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const { orgId } = await params;
  await apiOrgRole(request, orgId, "viewer");
  const members = await db
    .select({ userId: users.id, name: users.name, email: users.email, role: memberships.role, joinedAt: memberships.createdAt })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.orgId, orgId))
    .orderBy(asc(users.name));
  const pending = await db
    .select({ id: invites.id, email: invites.email, role: invites.role, expiresAt: invites.expiresAt, createdAt: invites.createdAt })
    .from(invites)
    .where(and(eq(invites.orgId, orgId), isNull(invites.usedAt), gt(invites.expiresAt, new Date())));
  return json({ members, invites: pending });
});
