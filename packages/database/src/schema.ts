import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();
/** USD amounts, stored with 8 decimal places. Read back as numbers via `mode: number`. */
const usd = (name: string) => numeric(name, { precision: 20, scale: 8, mode: "number" });

// ---------------------------------------------------------------------------
// Identity and tenancy
// ---------------------------------------------------------------------------

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    failedLoginCount: integer("failed_login_count").notNull().default(0),
    lockedUntil: ts("locked_until"),
    lastLoginAt: ts("last_login_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_email_lower_idx").on(sql`lower(${t.email})`)],
);

export const sessions = pgTable(
  "sessions",
  {
    /** SHA-256 of the session token. The raw token only exists in the cookie. */
    id: text("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: ts("expires_at").notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

export const ROLES = ["viewer", "member", "admin", "owner"] as const;
export type Role = (typeof ROLES)[number];

export const memberships = pgTable(
  "memberships",
  {
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: text("role", { enum: ROLES }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.userId] }), index("memberships_user_idx").on(t.userId)],
);

export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role", { enum: ROLES }).notNull(),
    tokenHash: text("token_hash").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    expiresAt: ts("expires_at").notNull(),
    usedAt: ts("used_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("invites_token_idx").on(t.tokenHash), index("invites_org_idx").on(t.orgId)],
);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("projects_org_idx").on(t.orgId)],
);

export const projectSettings = pgTable("project_settings", {
  projectId: uuid("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  capturePayloads: boolean("capture_payloads").notNull().default(true),
  redactSecrets: boolean("redact_secrets").notNull().default(true),
  redactEmails: boolean("redact_emails").notNull().default(false),
  redactKeys: text("redact_keys").array().notNull().default(sql`'{}'::text[]`),
  retentionDays: integer("retention_days").notNull().default(30),
  maxPayloadBytes: integer("max_payload_bytes").notNull().default(32768),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** First characters of the key, shown in the UI so keys can be told apart. */
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    lastUsedAt: ts("last_used_at"),
    expiresAt: ts("expires_at"),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("api_keys_hash_idx").on(t.keyHash), index("api_keys_project_idx").on(t.projectId)],
);

// ---------------------------------------------------------------------------
// Observability data
// ---------------------------------------------------------------------------

export const agents = pgTable(
  "agents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    framework: text("framework"),
    model: text("model"),
    environment: text("environment").notNull().default("development"),
    status: text("status", { enum: ["active", "archived"] }).notNull().default("active"),
    /** True when the agent was created by hand in the dashboard rather than by ingestion. */
    registeredManually: boolean("registered_manually").notNull().default(false),
    firstSeenAt: ts("first_seen_at"),
    lastActiveAt: ts("last_active_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("agents_project_name_env_idx").on(t.projectId, t.name, t.environment)],
);

export const traces = pgTable(
  "traces",
  {
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    agentId: uuid("agent_id").references(() => agents.id, { onDelete: "set null" }),
    name: text("name"),
    environment: text("environment"),
    status: text("status", { enum: ["running", "success", "error"] }).notNull().default("running"),
    startedAt: ts("started_at").notNull(),
    endedAt: ts("ended_at"),
    durationMs: integer("duration_ms"),
    input: jsonb("input"),
    output: jsonb("output"),
    metadata: jsonb("metadata"),
    error: jsonb("error"),
    userId: text("user_id"),
    sessionId: text("session_id"),
    tags: text("tags").array(),
    promptTokens: bigint("prompt_tokens", { mode: "number" }).notNull().default(0),
    completionTokens: bigint("completion_tokens", { mode: "number" }).notNull().default(0),
    totalTokens: bigint("total_tokens", { mode: "number" }).notNull().default(0),
    costUsd: usd("cost_usd").notNull().default(0),
    /** Whether any part of the cost is estimated rather than provider-reported. */
    costEstimated: boolean("cost_estimated").notNull().default(false),
    llmCalls: integer("llm_calls").notNull().default(0),
    spanCount: integer("span_count").notNull().default(0),
    errorCount: integer("error_count").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.id] }),
    index("traces_project_started_idx").on(t.projectId, t.startedAt.desc()),
    index("traces_project_agent_started_idx").on(t.projectId, t.agentId, t.startedAt.desc()),
    index("traces_project_status_started_idx").on(t.projectId, t.status, t.startedAt.desc()),
  ],
);

export const spans = pgTable(
  "spans",
  {
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    traceId: text("trace_id").notNull(),
    id: text("id").notNull(),
    parentId: text("parent_id"),
    agentId: uuid("agent_id").references(() => agents.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    type: text("type", { enum: ["agent", "llm", "tool", "function", "retrieval", "http", "custom"] }).notNull(),
    status: text("status", { enum: ["running", "ok", "error"] }).notNull().default("ok"),
    startedAt: ts("started_at").notNull(),
    endedAt: ts("ended_at"),
    durationMs: integer("duration_ms"),
    input: jsonb("input"),
    output: jsonb("output"),
    metadata: jsonb("metadata"),
    provider: text("provider"),
    model: text("model"),
    promptTokens: integer("prompt_tokens"),
    completionTokens: integer("completion_tokens"),
    totalTokens: integer("total_tokens"),
    costUsd: usd("cost_usd"),
    costSource: text("cost_source", { enum: ["provider", "estimated", "none"] }).notNull().default("none"),
    errorType: text("error_type"),
    errorCategory: text("error_category"),
    errorMessage: text("error_message"),
    errorStack: text("error_stack"),
    errorGroupId: uuid("error_group_id"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.traceId, t.id] }),
    index("spans_project_started_idx").on(t.projectId, t.startedAt.desc()),
    index("spans_project_llm_idx").on(t.projectId, t.startedAt.desc()).where(sql`${t.type} = 'llm'`),
    index("spans_project_model_idx").on(t.projectId, t.model),
    index("spans_error_group_idx").on(t.errorGroupId),
  ],
);

export const errorGroups = pgTable(
  "error_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    fingerprint: text("fingerprint").notNull(),
    type: text("type").notNull(),
    category: text("category").notNull(),
    message: text("message").notNull(),
    spanName: text("span_name"),
    agentId: uuid("agent_id").references(() => agents.id, { onDelete: "set null" }),
    count: integer("count").notNull().default(0),
    firstSeenAt: ts("first_seen_at").notNull(),
    lastSeenAt: ts("last_seen_at").notNull(),
    lastTraceId: text("last_trace_id"),
    lastStack: text("last_stack"),
    status: text("status", { enum: ["open", "resolved", "ignored"] }).notNull().default("open"),
  },
  (t) => [
    uniqueIndex("error_groups_fingerprint_idx").on(t.projectId, t.fingerprint),
    index("error_groups_last_seen_idx").on(t.projectId, t.lastSeenAt.desc()),
  ],
);

export const modelPrices = pgTable(
  "model_prices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    provider: text("provider"),
    modelPattern: text("model_pattern").notNull(),
    inputPerMTok: usd("input_per_mtok").notNull(),
    outputPerMTok: usd("output_per_mtok").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("model_prices_pattern_idx").on(t.projectId, t.modelPattern)],
);

export const ingestionSources = pgTable(
  "ingestion_sources",
  {
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    /** "sdk", "otlp" or "http" */
    kind: text("kind").notNull(),
    sdkName: text("sdk_name").notNull(),
    sdkVersion: text("sdk_version"),
    eventCount: bigint("event_count", { mode: "number" }).notNull().default(0),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.kind, t.sdkName] })],
);

// ---------------------------------------------------------------------------
// Alerting
// ---------------------------------------------------------------------------

export const ALERT_RULE_TYPES = ["error_rate", "latency_p95", "budget", "inactivity", "token_spike", "error_count"] as const;
export type AlertRuleType = (typeof ALERT_RULE_TYPES)[number];

export const alertRules = pgTable(
  "alert_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type", { enum: ALERT_RULE_TYPES }).notNull(),
    config: jsonb("config").notNull(),
    channelIds: uuid("channel_ids").array().notNull().default(sql`'{}'::uuid[]`),
    enabled: boolean("enabled").notNull().default(true),
    cooldownMinutes: integer("cooldown_minutes").notNull().default(60),
    state: text("state", { enum: ["ok", "firing"] }).notNull().default("ok"),
    lastValue: numeric("last_value", { mode: "number" }),
    lastEvaluatedAt: ts("last_evaluated_at"),
    lastTriggeredAt: ts("last_triggered_at"),
    createdAt: createdAt(),
  },
  (t) => [index("alert_rules_project_idx").on(t.projectId)],
);

export const alertEvents = pgTable(
  "alert_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    ruleId: uuid("rule_id").notNull().references(() => alertRules.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["triggered", "resolved"] }).notNull(),
    value: numeric("value", { mode: "number" }),
    message: text("message").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("alert_events_project_idx").on(t.projectId, t.createdAt.desc())],
);

export const CHANNEL_TYPES = ["webhook", "slack", "discord", "email"] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];

export const notificationChannels = pgTable(
  "notification_channels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type", { enum: CHANNEL_TYPES }).notNull(),
    /** AES-256-GCM encrypted JSON config (webhook URL, recipients). */
    configEncrypted: text("config_encrypted").notNull(),
    /** Masked, display-safe summary of the config. */
    configPreview: text("config_preview").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("notification_channels_project_idx").on(t.projectId)],
);

export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id").notNull().references(() => notificationChannels.id, { onDelete: "cascade" }),
    alertEventId: uuid("alert_event_id").references(() => alertEvents.id, { onDelete: "cascade" }),
    /** Snapshot of the message so retries send exactly what was decided at trigger time. */
    payload: jsonb("payload").notNull(),
    status: text("status", { enum: ["pending", "success", "failed"] }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    responseStatus: integer("response_status"),
    lastError: text("last_error"),
    nextAttemptAt: ts("next_attempt_at").notNull().defaultNow(),
    deliveredAt: ts("delivered_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("notification_deliveries_pending_idx").on(t.status, t.nextAttemptAt),
    index("notification_deliveries_project_idx").on(t.projectId, t.createdAt.desc()),
  ],
);

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").references(() => organizations.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    target: text("target"),
    metadata: jsonb("metadata"),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_logs_org_idx").on(t.orgId, t.createdAt.desc())],
);
