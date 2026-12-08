import { z } from "zod";
import { ROLES, invites } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiOrgRole, roleAtLeast } from "@/server/authz";
import { randomToken, sha256 } from "@/server/crypto";
import { env } from "@/server/env";
import { forbidden, handle, json, readJson } from "@/server/http/respond";
import { clientIp } from "@/server/http/guard";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ orgId: string }> };

/** Creates a single-use invite link valid for 7 days. The link is shown once. */
export const POST = handle(async (request: Request, { params }: Ctx) => {
  const { orgId } = await params;
  const actor = await apiOrgRole(request, orgId, "admin");
  const input = await readJson(request, z.object({ email: z.email().max(254), role: z.enum(ROLES) }));
  if (roleAtLeast(input.role, "admin") && actor.role !== "owner") throw forbidden("Only owners can invite admins or owners.");
  const token = randomToken(32);
  await db.insert(invites).values({
    orgId,
    email: input.email,
    role: input.role,
    tokenHash: sha256(token),
    createdBy: actor.user.id,
    expiresAt: new Date(Date.now() + 7 * 86_400_000),
  });
  const origin = env().APP_URL ?? new URL(request.url).origin;
  await audit({ orgId, actorUserId: actor.user.id, action: "invite.created", target: input.email, metadata: { role: input.role }, ip: clientIp(request) });
  return json({ url: new URL(`/invite/${token}`, origin).toString() }, { status: 201 });
});
