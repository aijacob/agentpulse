import { z } from "zod";
import { eq } from "drizzle-orm";
import { users } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiUser } from "@/server/authz";
import { hashPassword, passwordProblem, verifyPassword } from "@/server/auth/password";
import { destroyOtherSessions } from "@/server/auth/session";
import { badRequest, handle, json, readJson } from "@/server/http/respond";
import { clientIp } from "@/server/http/guard";
import { audit } from "@/server/audit";

const body = z.object({ currentPassword: z.string().max(256), newPassword: z.string().max(256) });

export const POST = handle(async (request: Request) => {
  const user = await apiUser(request);
  const input = await readJson(request, body);
  const problem = passwordProblem(input.newPassword);
  if (problem) throw badRequest(problem);
  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id));
  if (!row || !(await verifyPassword(row.hash, input.currentPassword))) throw badRequest("Current password is incorrect.");
  await db.update(users).set({ passwordHash: await hashPassword(input.newPassword) }).where(eq(users.id, user.id));
  await destroyOtherSessions(user.id);
  await audit({ actorUserId: user.id, action: "user.password_changed", target: user.email, ip: clientIp(request) });
  return json({ ok: true });
});
