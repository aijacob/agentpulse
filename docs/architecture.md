# AgentPulse architecture

This document describes how AgentPulse is put together, why it is built this way, and where to extend it. It is written for contributors who have never seen the codebase.

## 1. System overview

```
 ┌──────────────────────────┐        ┌──────────────────────────────────────────────┐
 │ Your AI application      │        │ AgentPulse server (apps/web, Next.js)        │
 │                          │  HTTPS │                                              │
 │  @aijacob/agentpulse (TS)    ├───────►│  /api/v1/ingest      native batch ingestion  │
 │  agentpulse (Python)     │        │  /api/v1/otlp/v1/traces  OTLP/HTTP JSON      │
 │  any OTel GenAI exporter │        │        │                                     │
 └──────────────────────────┘        │        ▼                                     │
                                     │  validate → redact → truncate → cost → store │
                                     │        │                    │                │
                                     │        ▼                    ▼                │
                                     │  ┌───────────┐      NOTIFY agentpulse_live   │
                                     │  │PostgreSQL │◄──── LISTEN (SSE fan-out)     │
                                     │  └───────────┘                               │
                                     │        ▲                                     │
                                     │  Dashboard (React Server Components + REST)  │
                                     │  Worker (alerts, deliveries, retention)      │
                                     └──────────────────────────────────────────────┘
```

AgentPulse ships as **one service plus PostgreSQL**. The Next.js app serves the dashboard, the REST API, the ingestion endpoints, the Server-Sent Events stream, and runs a background worker loop.

## 2. Repository layout

| Path | Package | Purpose |
| --- | --- | --- |
| `apps/web` | `@agentpulse/web` | Dashboard UI, REST API, ingestion, SSE, worker |
| `packages/database` | `@agentpulse/database` | Drizzle schema, SQL migrations, DB client |
| `packages/shared` | `@agentpulse/shared` | Ingestion contract (zod), redaction, cost maths, shared types |
| `packages/sdk-typescript` | `@aijacob/agentpulse` | TypeScript/JavaScript SDK plus OpenAI and Anthropic wrappers |
| `sdks/python` | `agentpulse` | Python SDK plus OpenAI, Anthropic and LangChain integrations |
| `examples/*` | | Runnable example agents |
| `docker/` | | Production Dockerfile |
| `docs/` | | Guides, API reference, decisions |

## 3. Architecture decisions

**ADR-001: One application service instead of separate `apps/web` and `apps/api`.**
The original brief suggested a separate API app. For a self-hosted tool, every extra service is one more thing to deploy, secure and upgrade. Next.js route handlers give us a full REST API in the same process, share the same data access layer and the same authorisation checks as the UI, and keep `docker compose up` to two containers. If ingestion volume ever needs independent scaling, the ingestion pipeline (`apps/web/src/server/ingest`) is already isolated behind a pure function and can be lifted into its own service.

**ADR-002: PostgreSQL only, no Redis in v0.x.**
Live events use PostgreSQL `LISTEN/NOTIFY`, the worker uses a PostgreSQL advisory lock so only one instance runs each cycle, and brute-force protection is persisted on the user row. Redis would add a second stateful dependency for little gain at this scale. Two limits follow from this and are documented: the per-API-key ingestion rate limiter is in memory (per instance), and very high ingestion volumes will eventually want a queue. Both are on the roadmap.

**ADR-003: Drizzle ORM over Prisma.**
Drizzle has no query engine binary, which keeps the runtime image small and the cold start fast. Migrations are plain SQL files committed under `packages/database/drizzle`, so they can be reviewed and applied with any tool.

**ADR-004: An execution is a trace.**
The brief lists "executions" and "traces" separately. In practice one agent execution produces exactly one trace, so they are one table (`traces`). An "LLM request" is a span with `type = 'llm'`, and token usage and cost records live on that span and are rolled up onto the trace. This avoids three tables that would always be written together.

**ADR-005: Cost is computed at ingest time.**
If the SDK sends a provider-reported cost, it is stored with `cost_source = 'provider'`. Otherwise, if the project has a price configured for the model, the cost is estimated and stored with `cost_source = 'estimated'`. When a price is changed, estimated costs for that model are recalculated. AgentPulse ships **without** built-in model prices, because provider prices change and a stale bundled table would silently produce wrong numbers. Prices are configured per project in Settings.

**ADR-006: Redaction happens on the server, before persistence.**
SDKs can also drop payloads client-side, but the server is the enforcement point: payload capture can be switched off per project, sensitive keys and built-in secret patterns are redacted, and oversized payloads are truncated before anything touches the database.

**ADR-007: Self-hosted defaults are closed.**
After the first account is created, public sign-up is disabled; teammates join through single-use invite links. Docker Compose binds the web port to `127.0.0.1` and does not publish PostgreSQL.

**ADR-008: Apache-2.0 licence.**
Apache-2.0 is permissive like MIT, but adds an explicit patent grant and a clear contribution licence, which matters for a tool that companies will run in production. See `LICENSE`.

## 4. Data model

All tenant data hangs off `projects`, and every project belongs to one `organization`. Every query in the data access layer starts from a project the caller has been authorised for. Trace and span primary keys include `project_id`, so a client cannot overwrite another tenant's trace by reusing its ID.

| Table | Key columns | Notes |
| --- | --- | --- |
| `users` | email, password_hash (Argon2id), failed_login_count, locked_until | |
| `sessions` | id = SHA-256(token), user_id, expires_at | raw token only in an httpOnly cookie |
| `organizations` | name, slug | |
| `memberships` | org_id, user_id, role | roles: owner, admin, member, viewer |
| `invites` | token_hash, org_id, role, email, expires_at, used_at | single use |
| `projects` | org_id, name, is_demo | demo projects are labelled everywhere |
| `project_settings` | capture_payloads, redact_builtin, redact_keys, retention_days, max_payload_bytes | |
| `api_keys` | project_id, prefix, key_hash (SHA-256), last_used_at, revoked_at, expires_at | raw key shown once |
| `agents` | project_id, name, environment, framework, model, status | unique (project, name, environment) |
| `traces` | (project_id, id), agent_id, status, timings, input/output, token and cost roll-ups | one row per execution |
| `spans` | (project_id, trace_id, id), parent_id, type, model, provider, tokens, cost, cost_source, error_* | LLM requests are `type = 'llm'` |
| `error_groups` | project_id, fingerprint, type, message, count, first/last seen, status | deduplicates repeated errors |
| `model_prices` | project_id, model_pattern, input/output USD per million tokens | `gpt-4o*` style prefix patterns |
| `ingestion_sources` | project_id, kind, sdk_name, sdk_version, last_seen_at, event_count | powers the Integrations screen |
| `alert_rules` | type, config (jsonb), channel_ids, state, cooldown | budgets are rules of type `budget` |
| `alert_events` | rule_id, status, value, message | |
| `notification_channels` | type, config_encrypted (AES-256-GCM), config_preview | secrets never returned to the browser |
| `notification_deliveries` | channel_id, alert_event_id, status, attempts, next_attempt_at, last_error | retries with backoff |
| `audit_logs` | org_id, project_id, actor, action, target, ip | sensitive actions only |

## 5. Ingestion pipeline

1. **Authenticate**: `Authorization: Bearer ap_...`, SHA-256 lookup, revoked/expired keys rejected.
2. **Rate limit**: per key, in memory.
3. **Size limit**: request bodies over `AGENTPULSE_MAX_BODY_BYTES` (default 1 MB) are rejected before parsing.
4. **Validate**: the batch is validated with the zod contract in `@agentpulse/shared`. Invalid events are rejected individually and reported back; valid events are still stored.
5. **Redact and truncate**: project privacy settings are applied to `input`, `output` and `metadata`.
6. **Resolve agent**: agents are registered automatically from the first event that names them, and `last_active_at` is updated.
7. **Cost**: provider-reported cost, else estimated from project prices, else none.
8. **Upsert** traces and spans (idempotent by ID), roll token and cost totals up to the trace, group errors by fingerprint.
9. **Notify**: a small `NOTIFY agentpulse_live` payload feeds the live activity stream.

The OTLP endpoint converts OpenTelemetry spans (GenAI semantic conventions: `gen_ai.system`, `gen_ai.request.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.tool.name`, ...) into the same internal events and runs the same pipeline.

## 6. Worker

The worker starts inside the server process (`instrumentation.ts`) unless `AGENTPULSE_WORKER=false`. Every cycle takes a PostgreSQL advisory lock, so running several replicas is safe. Each cycle:

- evaluates enabled alert rules and creates alert events, respecting cooldowns;
- delivers pending notifications with retries at 1, 5, 15, 60 and 240 minutes;
- once an hour, deletes traces older than each project's retention period.

## 7. Extension points

- **New ingestion format**: write a converter to the internal event shape (see `apps/web/src/server/ingest/otlp.ts`) and route it through `ingestBatch`.
- **New notification channel**: add a sender in `apps/web/src/server/notify/senders.ts` and its config schema.
- **New alert rule type**: add an evaluator in `apps/web/src/server/alerts/evaluators.ts`.
- **New framework integration**: SDK integrations only use the public span API, see `packages/sdk-typescript/src/integrations` and `sdks/python/agentpulse/integrations`.

## 8. Technical risks and how they are handled

| Risk | Mitigation |
| --- | --- |
| Sensitive prompts stored in a monitoring tool | payload capture switch, server-side redaction, retention, export and delete, RBAC on trace detail |
| Tenant data leakage | composite keys with `project_id`, single authorisation entry point, isolation tests |
| Ingestion bursts | body size limit, batch limit, per-key rate limit, idempotent upserts so SDK retries are safe |
| Wrong cost numbers | no bundled prices, cost source labelled in every view |
| Webhook SSRF | private, loopback and link-local destinations blocked at connect time unless explicitly allowed |
| Large tables | indexes on `(project_id, started_at)`, retention cleanup; partitioning is on the roadmap |
