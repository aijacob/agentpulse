import { SDK_NAME, SDK_VERSION } from "./version";

export type WireEvent = { type: "trace" | "span"; body: Record<string, unknown> };

export interface TransportOptions {
  apiKey: string;
  endpoint: string;
  flushIntervalMs: number;
  maxBatchSize: number;
  maxQueueSize: number;
  timeoutMs: number;
  maxRetries: number;
  fetch: typeof fetch;
  onError: (error: Error) => void;
  debug: boolean;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class SendError extends Error {
  constructor(
    message: string,
    public status?: number,
    public retryable = false,
    public retryAfterMs?: number,
  ) {
    super(message);
    this.name = "AgentPulseSendError";
  }
}

/**
 * Batches events and sends them in the background. Sending never throws into
 * the instrumented application: failures go to `onError`.
 */
export class Transport {
  private queue: WireEvent[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private inflight = new Set<Promise<void>>();
  private dropped = 0;

  constructor(private options: TransportOptions) {}

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.flush(), this.options.flushIntervalMs);
    (this.timer as { unref?: () => void }).unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  enqueue(event: WireEvent) {
    if (this.queue.length >= this.options.maxQueueSize) {
      this.queue.shift();
      this.dropped++;
      if (this.dropped === 1 || this.dropped % 1000 === 0) {
        this.options.onError(new Error(`AgentPulse queue is full (${this.options.maxQueueSize}); ${this.dropped} events dropped so far`));
      }
    }
    this.queue.push(event);
    if (this.queue.length >= this.options.maxBatchSize) void this.flush();
  }

  get pending(): number {
    return this.queue.length;
  }

  /** Sends everything queued and waits for in-flight requests. */
  async flush(): Promise<void> {
    while (this.queue.length) {
      const batch = this.queue.splice(0, this.options.maxBatchSize);
      const p = this.sendWithRetry(batch).finally(() => this.inflight.delete(p));
      this.inflight.add(p);
    }
    await Promise.all([...this.inflight]);
  }

  private async sendWithRetry(batch: WireEvent[]): Promise<void> {
    let attempt = 0;
    for (;;) {
      try {
        await this.send(batch);
        return;
      } catch (error) {
        const e = error instanceof SendError ? error : new SendError(error instanceof Error ? error.message : String(error), undefined, true);
        if (!e.retryable || attempt >= this.options.maxRetries) {
          this.options.onError(new Error(`AgentPulse dropped ${batch.length} events: ${e.message}`));
          return;
        }
        attempt++;
        const backoff = e.retryAfterMs ?? Math.min(30_000, 500 * 2 ** (attempt - 1)) * (0.5 + Math.random() / 2);
        if (this.options.debug) console.debug(`[agentpulse] retry ${attempt} in ${Math.round(backoff)} ms: ${e.message}`);
        await sleep(backoff);
      }
    }
  }

  private async send(batch: WireEvent[]): Promise<void> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.options.timeoutMs);
    let response: Response;
    try {
      response = await this.options.fetch(`${this.options.endpoint.replace(/\/$/, "")}/api/v1/ingest`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.options.apiKey}`,
          "User-Agent": `${SDK_NAME}/${SDK_VERSION}`,
        },
        body: JSON.stringify({ sdk: { name: SDK_NAME, version: SDK_VERSION }, batch }),
        signal: controller.signal,
      });
    } catch (error) {
      throw new SendError(controller.signal.aborted ? `timed out after ${this.options.timeoutMs} ms` : error instanceof Error ? error.message : String(error), undefined, true);
    } finally {
      clearTimeout(timeout);
    }
    if (response.ok) {
      if (this.options.debug) {
        const body = (await response.json().catch(() => null)) as { rejected?: { index: number; error: string }[] } | null;
        if (body?.rejected?.length) console.debug("[agentpulse] rejected events", body.rejected);
      }
      return;
    }
    const text = await response.text().catch(() => "");
    let message = `HTTP ${response.status}`;
    try {
      message += `: ${(JSON.parse(text) as { error?: { message?: string } }).error?.message ?? text.slice(0, 200)}`;
    } catch {
      message += text ? `: ${text.slice(0, 200)}` : "";
    }
    const retryAfter = Number(response.headers.get("retry-after"));
    const retryable = response.status === 429 || response.status >= 500;
    throw new SendError(message, response.status, retryable, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined);
  }
}
