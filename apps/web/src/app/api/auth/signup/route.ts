import { z } from "zod";
import { createAccountWithOrg, findUserByEmail, signupAllowed } from "@/server/accounts";
import { createSession } from "@/server/auth/session";
import { passwordProblem } from "@/server/auth/password";
import { assertSameOrigin, clientIp } from "@/server/http/guard";
import { ApiError, badRequest, forbidden, handle, json, readJson } from "@/server/http/respond";
import { limiter } from "@/server/http/ratelimit";
import { audit } from "@/server/audit";

const body = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email().max(254),
  password: z.string().max(256),
  orgName: z.string().trim().max(100).optional(),
});

export const POST = handle(async (request: Request) => {
  assertSameOrigin(request);
  const ip = clientIp(request);
  if (!limiter("signup", 10, 60 * 60_000).check(ip ?? "unknown").allowed) {
    throw new ApiError(429, "Too many sign-up attempts. Try again later.", "rate_limited");
  }
  if (!(await signupAllowed())) throw forbidden("Sign-up is closed on this instance. Ask an admin for an invite link.");
  const input = await readJson(request, body);
  const problem = passwordProblem(input.password);
  if (problem) throw badRequest(problem);
  if (await findUserByEmail(input.email)) throw badRequest("An account with this email already exists.");
  const account = await createAccountWithOrg(input);
  await createSession(account.userId, { ip, userAgent: request.headers.get("user-agent") });
  await audit({ orgId: account.orgId, actorUserId: account.userId, action: "user.signup", target: input.email, ip });
  return json({ projectId: account.projectId }, { status: 201 });
});
