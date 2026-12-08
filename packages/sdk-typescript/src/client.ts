import { AsyncLocalStorage } from "node:async_hooks";
import { Transport, type WireEvent } from "./transport";
import { newSpanId, newTraceId, readEnv, toErrorInfo, toSerializable, type ErrorInfo } from "./util";

export type SpanType = "agent" | "llm" | "tool" | "function" | "retrieval" | "http" | "custom";

export interface Usage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface AgentPulseOptions {
  /** Project API key. Defaults to `AGENTPULSE_API_KEY`. */
  apiKey?: string;
  /** Base URL of your AgentPulse server. Defaults to `AGENTPULSE_ENDPOINT`, then `http://localhost:3000`. */
  endpoint?: string;
  /** Default environment for agents. Defaults to `AGENTPULSE_ENVIRONMENT`, then `development`. */
  environment?: string;
  /** Set to false to turn the SDK into a no-op (for example in tests). Defaults to true when an API key is present. */
  enabled?: boolean;
  /** Send inputs and outputs. When false, only timings, tokens, models and errors are sent. Default true. */
  capturePayloads?: boolean;
  /** Called on every input, output and metadata value before it leaves the process. Return a redacted copy. */
  redact?: (value: unknown, field: "input" | "output" | "metadata") => unknown;
  /** How often queued events are sent. Default 1000 ms. */
  flushIntervalMs?: number;
  /** Maximum events per request. Default 100, server maximum 500. */
  maxBatchSize?: number;
  /** Events kept in memory while the server is unreachable. Oldest are dropped first. Default 10000. */
  maxQueueSize?: number;
  /** Per-request timeout. Default 10000 ms. */
  timeoutMs?: number;
  /** Retries for network errors, 429 and 5xx responses, with exponential backoff. Default 3. */
  maxRetries?: number;
  /** Custom fetch implementation. */
  fetch?: typeof fetch;
  /** Receives send failures. Defaults to a console warning. The SDK never throws into your code. */
  onError?: (error: Error) => void;
  /** Log retries and rejected events. */
  debug?: boolean;
}

export interface AgentOptions {
  name: string;
  framework?: string;
  model?: string;
  description?: string;
  environment?: string;
}

export interface TraceOptions {
  name?: string;
  input?: unknown;
  metadata?: Record<string, unknown>;
  userId?: string;
  sessionId?: string;
  tags?: string[];
  /** Create a root span of type `agent` that other spans nest under. Default true. */
  rootSpan?: boolean;
  /** Record the callback's return value as the trace output. Default true. */
  captureResult?: boolean;
}

export interface SpanOptions {
  name: string;
  type?: SpanType;
  input?: unknown;
  metadata?: Record<string, unknown>;
  model?: string;
  provider?: string;
  /** Explicit parent. Defaults to the active span (inside `withSpan`) or the trace's root span. */
  parent?: Span;
  /** Record the callback's return value as the span output (withSpan only). Default true. */
  captureResult?: boolean;
}

interface Context {
  trace: Trace;
  span?: Span;
}

const now = () => Date.now();

// One process-wide exit listener flushes every client, instead of one listener per client.
const liveClients = new Set<AgentPulse>();
let exitListenerInstalled = false;

/**
 * One span: a unit of work inside a trace (an LLM call, a tool call, a
 * retrieval). Spans are sent when they end.
 */
export class Span {
  readonly id = newSpanId();
  readonly startedAt = now();
  private endedAt?: number;
  private input?: unknown;
  private output?: unknown;
  private metadata?: Record<string, unknown>;
  private usage?: Usage;
  private costUsd?: number;
  private error?: ErrorInfo;
  private status?: "ok" | "error";
  public model?: string;
  public provider?: string;

  constructor(
    private readonly client: AgentPulse,
    readonly trace: Trace,
    readonly name: string,
    readonly type: SpanType,
    readonly parentId: string | null,
    options: Omit<SpanOptions, "name" | "type" | "parent"> = {},
  ) {
    this.input = options.input;
    this.metadata = options.metadata;
    this.model = options.model;
    this.provider = options.provider;
  }

  get traceId() {
    return this.trace.id;
  }

  get ended() {
    return this.endedAt !== undefined;
  }

  setInput(input: unknown): this {
    this.input = input;
    return this;
  }

  setOutput(output: unknown): this {
    this.output = output;
    return this;
  }

  setMetadata(metadata: Record<string, unknown>): this {
    this.metadata = { ...this.metadata, ...metadata };
    return this;
  }

  setModel(model: string, provider?: string): this {
    this.model = model;
    if (provider) this.provider = provider;
    return this;
  }

  /** Records token usage. A missing total is derived from the parts on the server. */
  setUsage(usage: Usage): this {
    this.usage = { ...this.usage, ...usage };
    return this;
  }

  /** Records a cost reported by the provider, in USD. Takes precedence over server-side estimates. */
  setCost(costUsd: number): this {
    this.costUsd = costUsd;
    return this;
  }

  /** Marks the span as failed and captures the error type, message and stack. */
  setError(error: unknown): this {
    this.error = toErrorInfo(error);
    this.status = "error";
    return this;
  }

  setStatus(status: "ok" | "error"): this {
    this.status = status;
    return this;
  }

  /** Creates a child span. */
  span(options: SpanOptions): Span {
    return this.trace.span({ ...options, parent: options.parent ?? this });
  }

  /** Runs `fn` inside a child span that ends automatically, recording errors and the result. */
  withSpan<T>(options: SpanOptions, fn: (span: Span) => Promise<T> | T): Promise<T> {
    return this.trace.withSpan({ ...options, parent: options.parent ?? this }, fn);
  }

  end(): void {
    if (this.endedAt !== undefined) return;
    this.endedAt = now();
    this.client._emit({
      type: "span",
      body: {
        id: this.id,
        traceId: this.trace.id,
        parentId: this.parentId,
        name: this.name,
        type: this.type,
        startedAt: this.startedAt,
        endedAt: this.endedAt,
        status: this.status ?? "ok",
        input: this.client._payload(this.input, "input"),
        output: this.client._payload(this.output, "output"),
        metadata: this.client._metadata(this.metadata),
        model: this.model,
        provider: this.provider,
        usage: this.usage,
        costUsd: this.costUsd,
        error: this.error,
      },
    });
  }
}

/** One agent execution. */
export class Trace {
  readonly id = newTraceId();
  readonly startedAt = now();
  private endedAt?: number;
  private input?: unknown;
  private output?: unknown;
  private metadata?: Record<string, unknown>;
  private userId?: string;
  private sessionId?: string;
  private tags: string[] = [];
  private error?: ErrorInfo;
  /** Root span created by `agent.trace()`; spans without a parent nest under it. */
  root?: Span;

  constructor(
    private readonly client: AgentPulse,
    readonly name: string | undefined,
    readonly agent: (AgentOptions & { environment: string }) | undefined,
    options: TraceOptions = {},
  ) {
    this.input = options.input;
    this.metadata = options.metadata;
    this.userId = options.userId;
    this.sessionId = options.sessionId;
    this.tags = options.tags ?? [];
  }

  setInput(input: unknown): this {
    this.input = input;
    return this;
  }
  setOutput(output: unknown): this {
    this.output = output;
    return this;
  }
  setMetadata(metadata: Record<string, unknown>): this {
    this.metadata = { ...this.metadata, ...metadata };
    return this;
  }
  setUserId(userId: string): this {
    this.userId = userId;
    return this;
  }
  setSessionId(sessionId: string): this {
    this.sessionId = sessionId;
    return this;
  }
  addTags(...tags: string[]): this {
    this.tags.push(...tags);
    return this;
  }
  setError(error: unknown): this {
    this.error = toErrorInfo(error);
    return this;
  }

  /** Creates a span. Its parent is `options.parent`, else the active span, else the root span. */
  span(options: SpanOptions): Span {
    const active = this.client._context()?.trace === this ? this.client._context()?.span : undefined;
    const parent = options.parent ?? active ?? this.root;
    return new Span(this.client, this, options.name, options.type ?? "custom", parent?.id ?? null, options);
  }

  /**
   * Runs `fn` inside a span that ends automatically. Spans created inside
   * `fn`, including in nested async calls, become its children.
   */
  async withSpan<T>(options: SpanOptions, fn: (span: Span) => Promise<T> | T): Promise<T> {
    const span = this.span(options);
    try {
      const result = await this.client._run({ trace: this, span }, () => fn(span));
      if (options.captureResult !== false && result !== undefined) span.setOutput(result);
      return result;
    } catch (error) {
      span.setError(error);
      throw error;
    } finally {
      span.end();
    }
  }

  /** Sends the trace start so it shows up live as running. Called automatically by `agent.trace()`. */
  _start() {
    this.client._emit({ type: "trace", body: this.body() });
  }

  end(options: { status?: "success" | "error" } = {}): void {
    if (this.endedAt !== undefined) return;
    this.root?.end();
    this.endedAt = now();
    this.client._emit({ type: "trace", body: { ...this.body(), endedAt: this.endedAt, status: options.status ?? (this.error ? "error" : "success") } });
  }

  private body(): Record<string, unknown> {
    return {
      id: this.id,
      name: this.name,
      agent: this.agent,
      startedAt: this.startedAt,
      status: "running",
      input: this.client._payload(this.input, "input"),
      output: this.client._payload(this.output, "output"),
      metadata: this.client._metadata(this.metadata),
      userId: this.userId,
      sessionId: this.sessionId,
      tags: this.tags.length ? this.tags.slice(0, 20) : undefined,
      error: this.error,
    };
  }
}

/** A named agent. Every trace started from it is attributed to it. */
export class Agent {
  readonly options: AgentOptions & { environment: string };

  constructor(
    private readonly client: AgentPulse,
    options: AgentOptions,
  ) {
    this.options = { ...options, environment: options.environment ?? client.environment };
  }

  get name() {
    return this.options.name;
  }

  /**
   * Runs `fn` as one traced execution. Errors are recorded and re-thrown; the
   * return value becomes the trace output.
   */
  trace<T>(fn: (trace: Trace) => Promise<T> | T, options: TraceOptions = {}): Promise<T> {
    return this.client._runTrace(this.options, fn, options);
  }

  /** Starts a trace you end yourself with `trace.end()`, for work that spans callbacks. */
  startTrace(options: TraceOptions = {}): Trace {
    return this.client._startTrace(this.options, options);
  }
}

/** The AgentPulse client. Create one per process and reuse it. */
export class AgentPulse {
  readonly environment: string;
  readonly enabled: boolean;
  /** @internal */
  readonly transport?: Transport;
  private readonly storage = new AsyncLocalStorage<Context>();
  private readonly capturePayloads: boolean;
  private readonly redactFn?: AgentPulseOptions["redact"];
  private exitHookInstalled = false;

  constructor(options: AgentPulseOptions = {}) {
    const apiKey = options.apiKey ?? readEnv("AGENTPULSE_API_KEY");
    const endpoint = options.endpoint ?? readEnv("AGENTPULSE_ENDPOINT") ?? "http://localhost:3000";
    this.environment = (options.environment ?? readEnv("AGENTPULSE_ENVIRONMENT") ?? "development").toLowerCase();
    this.enabled = options.enabled ?? Boolean(apiKey);
    this.capturePayloads = options.capturePayloads ?? true;
    this.redactFn = options.redact;
    const onError = options.onError ?? ((e: Error) => console.warn(`[agentpulse] ${e.message}`));
    if (this.enabled && !apiKey) onError(new Error("AgentPulse is enabled but no API key was given; set AGENTPULSE_API_KEY."));
    if (this.enabled && apiKey) {
      this.transport = new Transport({
        apiKey,
        endpoint,
        flushIntervalMs: options.flushIntervalMs ?? 1000,
        maxBatchSize: Math.min(options.maxBatchSize ?? 100, 500),
        maxQueueSize: options.maxQueueSize ?? 10_000,
        timeoutMs: options.timeoutMs ?? 10_000,
        maxRetries: options.maxRetries ?? 3,
        fetch: options.fetch ?? globalThis.fetch.bind(globalThis),
        onError,
        debug: options.debug ?? false,
      });
      this.transport.start();
      this.installExitHook();
    }
  }

  /** Declares an agent. Cheap: nothing is sent until it runs a trace. */
  agent(options: AgentOptions): Agent {
    return new Agent(this, options);
  }

  /** Runs a trace that is not attributed to any agent. */
  trace<T>(fn: (trace: Trace) => Promise<T> | T, options: TraceOptions = {}): Promise<T> {
    return this._runTrace(undefined, fn, options);
  }

  /** The trace active in the current async context, if any. */
  currentTrace(): Trace | undefined {
    return this.storage.getStore()?.trace;
  }

  /** The span active in the current async context, if any. */
  currentSpan(): Span | undefined {
    const ctx = this.storage.getStore();
    return ctx?.span ?? ctx?.trace.root;
  }

  /**
   * Runs `fn` in a span under the active trace. Outside a trace, it starts a
   * new trace for the call. Used by framework integrations.
   */
  async observe<T>(options: SpanOptions & { traceName?: string }, fn: (span: Span) => Promise<T> | T): Promise<T> {
    const trace = this.currentTrace();
    if (trace) return trace.withSpan({ ...options, parent: options.parent ?? this.storage.getStore()?.span }, fn);
    return this.trace((t) => t.withSpan(options, fn), { name: options.traceName ?? options.name, rootSpan: false, captureResult: false });
  }

  /**
   * Starts a span you end yourself, under the active trace or, outside a
   * trace, in a new trace that ends with the span. Used for streaming calls.
   */
  startSpan(options: SpanOptions & { traceName?: string }): { span: Span; end: (error?: unknown) => void } {
    const active = this.currentTrace();
    if (active) {
      const span = active.span({ ...options, parent: options.parent ?? this.storage.getStore()?.span });
      return {
        span,
        end: (error?: unknown) => {
          if (error !== undefined) span.setError(error);
          span.end();
        },
      };
    }
    const trace = this._startTrace(undefined, { name: options.traceName ?? options.name, rootSpan: false });
    const span = trace.span(options);
    return {
      span,
      end: (error?: unknown) => {
        if (span.ended) return;
        if (error !== undefined) {
          span.setError(error);
          trace.setError(error);
        }
        span.end();
        trace.end({ status: error !== undefined ? "error" : "success" });
      },
    };
  }

  /** Sends everything queued. Call before a short-lived process exits. */
  async flush(): Promise<void> {
    await this.transport?.flush();
  }

  /** Flushes and stops the background timer. */
  async shutdown(): Promise<void> {
    await this.flush();
    this.transport?.stop();
    liveClients.delete(this);
  }

  // -------------------------------------------------------------------------
  // Internal API (used by Trace, Span and integrations)
  // -------------------------------------------------------------------------

  /** @internal */
  _context(): Context | undefined {
    return this.storage.getStore();
  }

  /** @internal */
  _run<T>(ctx: Context, fn: () => T): T {
    return this.storage.run(ctx, fn);
  }

  /** @internal */
  _emit(event: WireEvent) {
    if (!this.transport) return;
    for (const key of Object.keys(event.body)) if (event.body[key] === undefined) delete event.body[key];
    this.transport.enqueue(event);
  }

  /** @internal */
  _payload(value: unknown, field: "input" | "output"): unknown {
    if (!this.capturePayloads || value === undefined) return undefined;
    const serial = toSerializable(value);
    return this.redactFn ? toSerializable(this.redactFn(serial, field)) : serial;
  }

  /** @internal */
  _metadata(value: Record<string, unknown> | undefined): unknown {
    if (!value) return undefined;
    const serial = toSerializable(value);
    return this.redactFn ? toSerializable(this.redactFn(serial, "metadata")) : serial;
  }

  /** @internal */
  _startTrace(agent: (AgentOptions & { environment: string }) | undefined, options: TraceOptions): Trace {
    const trace = new Trace(this, options.name ?? agent?.name, agent, options);
    if (agent && options.rootSpan !== false) {
      trace.root = new Span(this, trace, agent.name, "agent", null, { input: options.input });
    }
    trace._start();
    return trace;
  }

  /** @internal */
  async _runTrace<T>(agent: (AgentOptions & { environment: string }) | undefined, fn: (trace: Trace) => Promise<T> | T, options: TraceOptions): Promise<T> {
    const trace = this._startTrace(agent, options);
    try {
      const result = await this.storage.run({ trace, span: trace.root }, () => fn(trace));
      if (options.captureResult !== false && result !== undefined) {
        trace.setOutput(result);
        trace.root?.setOutput(result);
      }
      trace.end({ status: "success" });
      return result;
    } catch (error) {
      trace.setError(error);
      trace.root?.setError(error);
      trace.end({ status: "error" });
      throw error;
    }
  }

  private installExitHook() {
    if (this.exitHookInstalled || typeof process === "undefined" || typeof process.on !== "function") return;
    this.exitHookInstalled = true;
    liveClients.add(this);
    if (!exitListenerInstalled) {
      exitListenerInstalled = true;
      // `beforeExit` fires when the event loop drains, which lets pending batches go out.
      process.on("beforeExit", () => {
        for (const c of liveClients) if (c.transport?.pending) void c.flush();
      });
    }
  }
}
