import "server-only";
import { rawSql } from "../db";
import { errorMessage, log } from "../log";

export type LiveEventKind =
  | "execution.started"
  | "execution.completed"
  | "execution.failed"
  | "llm.request"
  | "tool.call"
  | "span.failed";

export interface LiveEvent {
  kind: LiveEventKind;
  traceId: string;
  name: string;
  status: string;
  agent?: string;
  environment?: string;
  model?: string;
  spanType?: string;
  tokens?: number;
  costUsd?: number;
  durationMs?: number;
  at?: string;
}

const CHANNEL = "agentpulse_live";
const MAX_NOTIFY_BYTES = 7800;

/**
 * Publishes events over PostgreSQL NOTIFY so that every server instance can
 * fan them out to its connected browsers. Payloads are small summaries;
 * nothing sensitive (inputs, outputs) is ever sent.
 */
export async function publishLive(projectId: string, events: LiveEvent[]) {
  if (!events.length) return;
  const at = new Date().toISOString();
  let batch = events.slice(0, 40).map((e) => ({ ...e, at }));
  let payload = JSON.stringify({ p: projectId, e: batch, n: events.length });
  while (Buffer.byteLength(payload) > MAX_NOTIFY_BYTES && batch.length > 1) {
    batch = batch.slice(0, Math.ceil(batch.length / 2));
    payload = JSON.stringify({ p: projectId, e: batch, n: events.length });
  }
  try {
    await rawSql()`select pg_notify(${CHANNEL}, ${payload})`;
  } catch (error) {
    log.warn("Live notify failed", { error: errorMessage(error) });
  }
}

type Listener = (events: LiveEvent[], total: number) => void;

const state = globalThis as unknown as {
  __agentpulseLive?: { listeners: Map<string, Set<Listener>>; started?: Promise<void> };
};

function registry() {
  state.__agentpulseLive ??= { listeners: new Map() };
  return state.__agentpulseLive;
}

async function ensureListening() {
  const reg = registry();
  reg.started ??= rawSql()
    .listen(CHANNEL, (payload) => {
      try {
        const message = JSON.parse(payload) as { p: string; e: LiveEvent[]; n: number };
        const set = reg.listeners.get(message.p);
        if (!set) return;
        for (const listener of set) listener(message.e, message.n);
      } catch (error) {
        log.warn("Bad live payload", { error: errorMessage(error) });
      }
    })
    .then(() => undefined)
    .catch((error: unknown) => {
      reg.started = undefined;
      throw error;
    });
  return reg.started;
}

export async function subscribeLive(projectId: string, listener: Listener): Promise<() => void> {
  await ensureListening();
  const reg = registry();
  let set = reg.listeners.get(projectId);
  if (!set) {
    set = new Set();
    reg.listeners.set(projectId, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) reg.listeners.delete(projectId);
  };
}
