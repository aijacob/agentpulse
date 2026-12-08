import { z } from "zod";

/**
 * AgentPulse ingestion contract, version 1.
 *
 * SDKs send batches of events to `POST /api/v1/ingest`. Every event is an
 * idempotent upsert keyed by its ID, so retries are always safe.
 */

export const SPAN_TYPES = ["agent", "llm", "tool", "function", "retrieval", "http", "custom"] as const;
export type SpanType = (typeof SPAN_TYPES)[number];

export const TRACE_STATUSES = ["running", "success", "error"] as const;
export type TraceStatus = (typeof TRACE_STATUSES)[number];

export const SPAN_STATUSES = ["running", "ok", "error"] as const;
export type SpanStatus = (typeof SPAN_STATUSES)[number];

export const MAX_BATCH_EVENTS = 500;

const id = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_.:-]+$/, "IDs may only contain letters, digits and _ . : -");

/** Accepts epoch milliseconds or an ISO-8601 string. */
const timestamp = z
  .union([z.number().finite().nonnegative(), z.string().max(64)])
  .transform((value, ctx) => {
    const date = typeof value === "number" ? new Date(value) : new Date(value);
    if (Number.isNaN(date.getTime())) {
      ctx.addIssue({ code: "custom", message: "Invalid timestamp" });
      return z.NEVER;
    }
    return date;
  });

const shortText = (max: number) => z.string().max(max);

export const environmentSchema = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[a-z0-9][a-z0-9-]*$/, "Environment must be lowercase letters, digits and dashes")
  .default("development");

export const agentRefSchema = z.object({
  name: z.string().min(1).max(200),
  environment: environmentSchema,
  framework: shortText(64).optional(),
  model: shortText(128).optional(),
  description: shortText(2000).optional(),
});
export type AgentRef = z.infer<typeof agentRefSchema>;

export const usageSchema = z.object({
  promptTokens: z.number().int().nonnegative().max(1e9).optional(),
  completionTokens: z.number().int().nonnegative().max(1e9).optional(),
  totalTokens: z.number().int().nonnegative().max(2e9).optional(),
});
export type Usage = z.infer<typeof usageSchema>;

export const errorInfoSchema = z.object({
  type: shortText(200).optional(),
  message: shortText(4000),
  stack: shortText(20000).optional(),
});
export type ErrorInfo = z.infer<typeof errorInfoSchema>;

const metadataSchema = z.record(z.string().max(200), z.unknown());

export const traceEventSchema = z.object({
  type: z.literal("trace"),
  body: z.object({
    id,
    name: shortText(300).optional(),
    agent: agentRefSchema.optional(),
    startedAt: timestamp,
    endedAt: timestamp.optional(),
    status: z.enum(TRACE_STATUSES).optional(),
    input: z.unknown().optional(),
    output: z.unknown().optional(),
    metadata: metadataSchema.optional(),
    userId: shortText(200).optional(),
    sessionId: shortText(200).optional(),
    tags: z.array(shortText(64)).max(20).optional(),
    error: errorInfoSchema.optional(),
  }),
});

export const spanEventSchema = z.object({
  type: z.literal("span"),
  body: z.object({
    id,
    traceId: id,
    parentId: id.optional().nullable(),
    name: z.string().min(1).max(300),
    type: z.enum(SPAN_TYPES).default("custom"),
    startedAt: timestamp,
    endedAt: timestamp.optional(),
    status: z.enum(SPAN_STATUSES).optional(),
    input: z.unknown().optional(),
    output: z.unknown().optional(),
    metadata: metadataSchema.optional(),
    provider: shortText(64).optional(),
    model: shortText(128).optional(),
    usage: usageSchema.optional(),
    /** Cost reported by the provider, in USD. Takes precedence over estimates. */
    costUsd: z.number().nonnegative().max(1e6).optional(),
    error: errorInfoSchema.optional(),
  }),
});

export const ingestEventSchema = z.discriminatedUnion("type", [traceEventSchema, spanEventSchema]);
export type IngestEvent = z.infer<typeof ingestEventSchema>;
export type TraceEvent = z.infer<typeof traceEventSchema>;
export type SpanEvent = z.infer<typeof spanEventSchema>;

export const sdkInfoSchema = z.object({
  name: shortText(64),
  version: shortText(32).optional(),
});

export const ingestEnvelopeSchema = z.object({
  sdk: sdkInfoSchema.optional(),
  batch: z.array(z.unknown()).min(1).max(MAX_BATCH_EVENTS),
});

export interface ParsedBatch {
  sdk?: z.infer<typeof sdkInfoSchema>;
  events: IngestEvent[];
  rejected: { index: number; error: string }[];
}

/**
 * Parses an ingestion envelope. Valid events are kept even when other events
 * in the same batch are invalid, so one bad event never drops a whole batch.
 */
export function parseIngestBatch(input: unknown): { ok: true; value: ParsedBatch } | { ok: false; error: string } {
  const envelope = ingestEnvelopeSchema.safeParse(input);
  if (!envelope.success) {
    return { ok: false, error: formatZodError(envelope.error) };
  }
  const events: IngestEvent[] = [];
  const rejected: { index: number; error: string }[] = [];
  envelope.data.batch.forEach((raw, index) => {
    const parsed = ingestEventSchema.safeParse(raw);
    if (parsed.success) events.push(parsed.data);
    else rejected.push({ index, error: formatZodError(parsed.error) });
  });
  return { ok: true, value: { sdk: envelope.data.sdk, events, rejected } };
}

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.length ? issue.path.join(".") + ": " : ""}${issue.message}`)
    .join("; ");
}
