import "server-only";
import { rawSql } from "./db";
import { errorMessage, log } from "./log";
import { evaluateAlerts } from "./alerts/engine";
import { processDueDeliveries } from "./notify/deliver";
import { purgeExpiredSessions } from "./auth/session";

const LOCK_KEY = 718_293_001; // arbitrary, constant advisory lock id
const TICK_MS = 30_000;
const ALERT_EVERY_MS = 60_000;
const RETENTION_EVERY_MS = 60 * 60_000;

const state = globalThis as unknown as { __agentpulseWorker?: { timer: NodeJS.Timeout; lastAlerts: number; lastRetention: number; running: boolean } };

/** Deletes data older than each project's retention period. */
export async function applyRetention(): Promise<{ traces: number; spans: number }> {
  const q = rawSql();
  const spans = await q`
    delete from spans s using project_settings ps
    where ps.project_id = s.project_id and s.started_at < now() - make_interval(days => ps.retention_days)`;
  const traces = await q`
    delete from traces t using project_settings ps
    where ps.project_id = t.project_id and t.started_at < now() - make_interval(days => ps.retention_days)`;
  await q`delete from notification_deliveries where created_at < now() - interval '30 days'`;
  await q`delete from alert_events where created_at < now() - interval '180 days'`;
  await q`
    delete from error_groups g using project_settings ps
    where ps.project_id = g.project_id and g.last_seen_at < now() - make_interval(days => ps.retention_days)`;
  return { traces: traces.count, spans: spans.count };
}

async function tick() {
  const s = state.__agentpulseWorker;
  if (!s || s.running) return;
  s.running = true;
  let reserved: Awaited<ReturnType<ReturnType<typeof rawSql>["reserve"]>> | undefined;
  try {
    reserved = await rawSql().reserve();
    const [row] = await reserved`select pg_try_advisory_lock(${LOCK_KEY}) as locked`;
    if (!row?.locked) return; // another instance is running this cycle
    try {
      const now = Date.now();
      if (now - s.lastAlerts >= ALERT_EVERY_MS) {
        s.lastAlerts = now;
        await evaluateAlerts();
      }
      await processDueDeliveries();
      if (now - s.lastRetention >= RETENTION_EVERY_MS) {
        s.lastRetention = now;
        const removed = await applyRetention();
        await purgeExpiredSessions();
        if (removed.traces || removed.spans) log.info("Retention cleanup", removed);
      }
    } finally {
      await reserved`select pg_advisory_unlock(${LOCK_KEY})`;
    }
  } catch (error) {
    log.error("Worker cycle failed", { error: errorMessage(error) });
  } finally {
    reserved?.release();
    s.running = false;
  }
}

export function startWorker() {
  if (state.__agentpulseWorker) return;
  const timer = setInterval(() => void tick(), TICK_MS);
  timer.unref();
  state.__agentpulseWorker = { timer, lastAlerts: 0, lastRetention: 0, running: false };
  setTimeout(() => void tick(), 5_000).unref();
  log.info("Background worker started");
}
