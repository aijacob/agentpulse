import { z } from "zod";
import { and, eq, gt, isNull } from "drizzle-orm";
import { invites, memberships, users } from "@agentpulse/database";
import { db } from "@/server/db";
import { sha256 } from "@/server/crypto";
import { findUserByEmail } from "@/server/accounts";
import { createSession, getSessionUser } from "@/server/auth/session";
import { hashPassword, passwordProblem } from "@/server/auth/password";
import { assertSameOrigin, clientIp } from "@/server/http/guard";
import { badRequest, handle, json, readJson } from "@/server/http/respond";
import { audit } from "@/server/audit";

const body = z.object({
  token: z.string().min(10).max(200),
  name: z.string().trim().min(1).max(100).optional(),
  password: z.string().max(256).optional(),
});

/**
 * Accepts an invite. New users set a name and password; a signed-in user
 * whose email matches the invite simply joins the organisation.
 */
export const POST = handle(async (request: Request) => {
  assertSameOrigin(request);
  const input = await readJson(request, body);
  const [invite] = await db
    .select()
    .from(invites)
    .where(and(eq(invites.tokenHash, sha256(input.token)), isNull(invites.usedAt), gt(invites.expiresAt, new Date())))
    .limit(1);
  if (!invite) throw badRequest("This invite link is invalid, expired or already used.");

  const ip = clientIp(request);
  const sessionUser = await getSessionUser();
  let userId: string;
  if (sessionUser) {
    if (sessionUser.email.toLowerCase() !== invite.email.toLowerCase()) {
      throw badRequest(`This invite is for ${invite.email}. Sign out and open the link again.`);
    }
    userId = sessionUser.id;
  } else {
    if (await findUserByEmail(invite.email)) throw badRequest("An account with this email already exists. Sign in first, then open the invite link.");
    if (!input.name || !input.password) throw badRequest("Name and password are required.");
    const problem = passwordProblem(input.password);
    if (problem) throw badRequest(problem);
    const [created] = await db
      .insert(users)
      .values({ name: input.name, email: invite.email, passwordHash: await hashPassword(input.password) })
      .returning({ id: users.id });
    if (!created) throw new Error("User insert failed");
    userId = created.id;
  }

  await db.transaction(async (tx) => {
    const used = await tx
      .update(invites)
      .set({ usedAt: new Date() })
      .where(and(eq(invites.id, invite.id), isNull(invites.usedAt)))
      .returning({ id: invites.id });
    if (!used.length) throw badRequest("This invite has already been used.");
    await tx.insert(memberships).values({ orgId: invite.orgId, userId, role: invite.role }).onConflictDoNothing();
  });
  if (!sessionUser) await createSession(userId, { ip, userAgent: request.headers.get("user-agent") });
  await audit({ orgId: invite.orgId, actorUserId: userId, action: "invite.accepted", target: invite.email, metadata: { role: invite.role }, ip });
  return json({ ok: true });
});
