import "server-only";

interface Window {
  count: number;
  resetAt: number;
}

/**
 * Fixed-window, in-memory rate limiter. Limits are per process; see
 * docs/architecture.md (ADR-002) for the multi-replica caveat.
 */
export class RateLimiter {
  private windows = new Map<string, Window>();
  private lastSweep = Date.now();

  constructor(
    private limit: number,
    private windowMs: number,
  ) {}

  check(key: string, now = Date.now()): { allowed: boolean; remaining: number; retryAfterSec: number } {
    this.sweep(now);
    let window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + this.windowMs };
      this.windows.set(key, window);
    }
    window.count += 1;
    const allowed = window.count <= this.limit;
    return {
      allowed,
      remaining: Math.max(0, this.limit - window.count),
      retryAfterSec: Math.ceil((window.resetAt - now) / 1000),
    };
  }

  private sweep(now: number) {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [key, window] of this.windows) if (window.resetAt <= now) this.windows.delete(key);
  }
}

const globalLimiters = globalThis as unknown as { __agentpulseLimiters?: Map<string, RateLimiter> };

export function limiter(name: string, limit: number, windowMs: number): RateLimiter {
  globalLimiters.__agentpulseLimiters ??= new Map();
  let instance = globalLimiters.__agentpulseLimiters.get(name);
  if (!instance) {
    instance = new RateLimiter(limit, windowMs);
    globalLimiters.__agentpulseLimiters.set(name, instance);
  }
  return instance;
}
