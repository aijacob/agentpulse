import { z } from "zod";
import { eq } from "drizzle-orm";
import { users } from "@agentpulse/database";
import { db } from "@/server/db";
import { findUserByEmail } from "@/server/accounts";
import { createSession } from "@/server/auth/session";
import { dummyVerify, verifyPassword } from "@/server/auth/password";
import { assertSameOrigin, clientIp } from "@/server/http/guard";
import { ApiError, handle, json, readJson } from "@/server/http/respond";
import { limiter } from "@/server/http/ratelimit";
import { audit } from "@/server/audit";

const body = z.object({ email: z.string().trim().max(254), password: z.string().max(256) });

const MAX_FAILURES = 10;
const LOCK_MINUTES = 15;
const INVALID = "Incorrect email or password.";

export const POST = handle(async (request: Request) => {
  assertSameOrigin(request);
  const ip = clientIp(request);
  if (!limiter("login-ip", 30, 60_000).check(ip ?? "unknown").allowed) {
    throw new ApiError(429, "Too many login attempts. Wait a minute and try again.", "rate_limited");
  }
  const input = await readJson(request, body);
  const user = await findUserByEmail(input.email);
  if (!user) {
    await dummyVerify(input.password);
    throw new ApiError(401, INVALID, "invalid_credentials");
  }
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    throw new ApiError(429, "This account is temporarily locked after repeated failed logins. Try again later.", "locked");
  }
  const ok = await verifyPassword(user.passwordHash, input.password);
  if (!ok) {
    const failures = user.failedLoginCount + 1;
    const lock = failures >= MAX_FAILURES;
    await db
      .update(users)
      .set({
        failedLoginCount: lock ? 0 : failures,
        lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : user.lockedUntil,
      })
      .where(eq(users.id, user.id));
    if (lock) await audit({ actorUserId: user.id, action: "user.locked", target: user.email, ip });
    throw new ApiError(401, INVALID, "invalid_credentials");
  }
  await db.update(users).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await createSession(user.id, { ip, userAgent: request.headers.get("user-agent") });
  return json({ ok: true });
});
