import "server-only";
import { env } from "../env";
import { forbidden } from "./respond";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF protection for cookie-authenticated endpoints. Session cookies are
 * SameSite=Lax; on top of that every state-changing request must come from our
 * own origin.
 */
export function assertSameOrigin(request: Request) {
  if (SAFE_METHODS.has(request.method)) return;
  const origin = request.headers.get("origin");
  if (!origin) throw forbidden("Missing Origin header");
  const allowed = new Set<string>();
  const appUrl = env().APP_URL;
  if (appUrl) allowed.add(new URL(appUrl).origin);
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (host) {
    const proto = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
    allowed.add(`${proto}://${host}`);
  }
  allowed.add(new URL(request.url).origin);
  if (!allowed.has(origin)) throw forbidden("Cross-origin request rejected");
}

export function clientIp(request: Request): string | null {
  if (env().AGENTPULSE_TRUST_PROXY) {
    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded) return forwarded.split(",")[0]?.trim() ?? null;
    const real = request.headers.get("x-real-ip");
    if (real) return real;
  }
  return null;
}
