# API reference

AgentPulse has two kinds of endpoints:

- **Ingestion** (`/api/v1/*`): authenticated with a project API key, used by SDKs and exporters. Write-only.
- **Management** (`/api/projects/*`, `/api/orgs/*`, `/api/auth/*`): authenticated with the dashboard session cookie, used by the dashboard. State-changing requests must send an `Origin` header matching the instance (CSRF protection).

All responses are JSON. Errors look like:

```json
{ "error": { "code": "validation_error", "message": "batch.0.body.startedAt: Invalid timestamp" } }
```

| Status | Meaning |
| --- | --- |
| 400 | Invalid input |
| 401 | Missing or invalid credentials |
| 403 | Authenticated but not allowed (role too low, or cross-origin request) |
| 404 | Not found, or not visible to you |
| 413 | Body larger than `AGENTPULSE_MAX_BODY_BYTES` |
| 415 | Unsupported content type (OTLP protobuf) |
| 429 | Rate limited; see `Retry-After` |

## Ingestion

### `POST /api/v1/ingest`

```
Authorization: Bearer ap_live_...
Content-Type: application/json
```

```json
{
  "sdk": { "name": "my-exporter", "version": "1.0.0" },
  "batch": [
    { "type": "trace", "body": { ... } },
    { "type": "span",  "body": { ... } }
  ]
}
```

At most 500 events per request. Events are **idempotent upserts** keyed by ID within the project: sending the same event twice changes nothing, and a later event for the same ID fills in fields (for example `endedAt` when a trace finishes). SDKs send a trace event when the trace starts (status `running`) and again when it ends. Spans are sent when they end.

Invalid events are rejected individually; valid events in the same batch are still stored.

```json
{ "accepted": 2, "rejected": [{ "index": 2, "error": "type: Invalid discriminator value" }] }
```

Timestamps are epoch milliseconds or ISO-8601 strings. IDs are 1–128 characters from `A-Z a-z 0-9 _ . : -`; the SDKs use 32 hex characters for traces and 16 for spans, as OpenTelemetry does.

#### Trace event body

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | required |
| `startedAt` | timestamp | required |
| `endedAt` | timestamp | marks the execution finished |
| `status` | `running` \| `success` \| `error` | defaults from `endedAt` and `error` |
| `name` | string | |
| `agent` | object | `{ name, environment?, framework?, model?, description? }`. Agents are created on first use; `environment` defaults to `development`. |
| `input`, `output` | any JSON | redacted and truncated on the server |
| `metadata` | object | |
| `userId`, `sessionId` | string | used for per-user cost and search |
| `tags` | string[] | up to 20 |
| `error` | object | `{ type?, message, stack? }` |

#### Span event body

| Field | Type | Notes |
| --- | --- | --- |
| `id`, `traceId` | string | required |
| `parentId` | string \| null | parent span |
| `name` | string | required |
| `type` | `agent` \| `llm` \| `tool` \| `function` \| `retrieval` \| `http` \| `custom` | default `custom`; LLM analytics use `llm` spans |
| `startedAt`, `endedAt` | timestamp | |
| `status` | `running` \| `ok` \| `error` | |
| `input`, `output`, `metadata` | JSON | |
| `provider`, `model` | string | |
| `usage` | object | `{ promptTokens?, completionTokens?, totalTokens? }` |
| `costUsd` | number | provider-reported cost; takes precedence over estimates |
| `error` | object | `{ type?, message, stack? }` |

Record token usage on the span that made the model call. Trace totals are the sum over its spans.

### `POST /api/v1/otlp/v1/traces`

OTLP/HTTP with **JSON** encoding (`Content-Type: application/json`). Protobuf returns 415.

```bash
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=https://agentpulse.example.com/api/v1/otlp/v1/traces
OTEL_EXPORTER_OTLP_TRACES_PROTOCOL=http/json
OTEL_EXPORTER_OTLP_TRACES_HEADERS="Authorization=Bearer ap_live_..."
```

Mapping:

| OpenTelemetry | AgentPulse |
| --- | --- |
| root span (no parent) | trace, plus an `agent` named after `gen_ai.agent.name` or `service.name` |
| `deployment.environment.name` | agent environment |
| `gen_ai.operation.name` = `execute_tool`, or `gen_ai.tool.name` | `tool` span |
| `gen_ai.operation.name` = `invoke_agent` / `create_agent` | `agent` span |
| `gen_ai.operation.name` = `embeddings` | `retrieval` span |
| other `gen_ai.*` spans | `llm` span |
| `gen_ai.provider.name` / `gen_ai.system` | provider |
| `gen_ai.response.model` / `gen_ai.request.model` | model |
| `gen_ai.usage.input_tokens` / `output_tokens` (or the older `prompt_tokens` / `completion_tokens`) | usage |
| status code ERROR, `exception` event | error (`exception.type`, `exception.message`, `exception.stacktrace`) |
| `openinference.span.kind`, `llm.*`, `input.value`, `output.value` | also understood |
| `agentpulse.span.type`, `agentpulse.cost_usd` | explicit overrides |

The response follows OTLP: `{}` or `{ "partialSuccess": { "rejectedSpans": n } }`.

## Management API

Session-authenticated. Viewer access is enough for reads unless noted. Role names: viewer < member < admin < owner.

### Auth and account

| Method and path | Body | Notes |
| --- | --- | --- |
| `POST /api/auth/signup` | `{ name, email, password, orgName? }` | Only when sign-up is open |
| `POST /api/auth/login` | `{ email, password }` | Locks the account for 15 min after 10 failures |
| `POST /api/auth/logout` | | |
| `POST /api/account/password` | `{ currentPassword, newPassword }` | Signs out other sessions |
| `POST /api/invites/accept` | `{ token, name?, password? }` | |

### Projects and organizations

| Method and path | Role |
| --- | --- |
| `GET /api/projects/:id` | viewer |
| `PATCH /api/projects/:id` `{ name }` | admin |
| `DELETE /api/projects/:id` `{ confirmName }` | owner |
| `GET, PATCH /api/projects/:id/settings` | viewer / admin |
| `POST /api/orgs/:orgId/projects` `{ name }` | admin |
| `PATCH /api/orgs/:orgId` `{ name }` | admin |
| `GET /api/orgs/:orgId/members` | viewer |
| `PATCH /api/orgs/:orgId/members/:userId` `{ role }` | admin (owner for admin/owner roles) |
| `DELETE /api/orgs/:orgId/members/:userId` | admin, or yourself |
| `POST /api/orgs/:orgId/invites` `{ email, role }` | admin; returns a single-use link |
| `DELETE /api/orgs/:orgId/invites/:inviteId` | admin |
| `POST /api/orgs/:orgId/demo` | admin; creates a labelled demo project |

Settings fields: `capturePayloads`, `redactSecrets`, `redactEmails`, `redactKeys[]`, `retentionDays` (1–3650), `maxPayloadBytes` (1024–1048576).

### API keys

| Method and path | Role |
| --- | --- |
| `GET /api/projects/:id/api-keys` | admin |
| `POST /api/projects/:id/api-keys` `{ name, expiresInDays? }` | admin; returns the raw key once |
| `DELETE /api/projects/:id/api-keys/:keyId` | admin; revokes |

### Observability data

| Method and path | Notes |
| --- | --- |
| `GET /api/projects/:id/metrics/overview?range=24h&agent=&env=` | Overview numbers, time series, rankings, model and error distribution |
| `GET /api/projects/:id/agents?range=&q=&environment=&status=` | |
| `POST /api/projects/:id/agents` `{ name, environment, description?, framework?, model? }` | member |
| `GET, PATCH /api/projects/:id/agents/:agentId` | PATCH: member; `{ description?, framework?, model?, status? }` |
| `GET /api/projects/:id/traces?range=&status=&agent=&env=&q=&model=&user=&minDuration=&cursor=&limit=` | Keyset pagination: pass `nextCursor` back as `cursor` |
| `GET /api/projects/:id/traces/:traceId` | Trace with all spans |
| `DELETE /api/projects/:id/traces/:traceId` | admin |
| `DELETE /api/projects/:id/traces` `{ before }` or `{ all: true }` | admin |
| `GET /api/projects/:id/export?range=30d` or `?from=&to=` | admin; NDJSON stream, one trace with its spans per line |
| `GET, PATCH /api/projects/:id/errors/:groupId` | PATCH: member; `{ status: open \| resolved \| ignored }` |
| `GET /api/projects/:id/live` | Server-Sent Events: `ready`, `activity` |

`range` accepts `15m`, `1h`, `24h`, `7d`, `30d`; or pass `from` and `to` as ISO timestamps (up to 400 days).

### Pricing and alerts

| Method and path | Role |
| --- | --- |
| `GET, POST /api/projects/:id/prices` `{ modelPattern, provider?, inputPerMTok, outputPerMTok }` | member for POST; recalculates estimated costs |
| `DELETE /api/projects/:id/prices/:priceId` | member |
| `GET, POST /api/projects/:id/alerts` `{ name, type, config, channelIds, cooldownMinutes }` | member for POST |
| `PATCH, DELETE /api/projects/:id/alerts/:ruleId` | member |
| `GET, POST /api/projects/:id/channels` `{ name, type, config }` | member for POST; webhooks return a signing secret once |
| `PATCH, DELETE /api/projects/:id/channels/:channelId` | member |
| `POST /api/projects/:id/channels/:channelId/test` | member |
| `GET /api/projects/:id/deliveries` | delivery log |

Alert rule configs:

| Type | Config |
| --- | --- |
| `error_rate` | `{ threshold: 0–1, windowMinutes, minExecutions, agentId? }` |
| `latency_p95` | `{ thresholdMs, windowMinutes, target: "execution" \| "llm", agentId? }` |
| `budget` | `{ period: "daily" \| "monthly", amountUsd, thresholdPct, agentId? }` (UTC days and months) |
| `inactivity` | `{ windowMinutes, agentId? }` |
| `token_spike` | `{ windowMinutes, multiplier, baselineHours, minTokens, agentId? }` |
| `error_count` | `{ threshold, windowMinutes, agentId? }` (same error group, counted once per trace) |

Channel configs: Slack and Discord `{ url }` (incoming webhook URLs), webhook `{ url }`, email `{ to: [..] }` (requires `SMTP_URL`, `SMTP_FROM`).

### Webhook payloads

```json
{
  "event": "alert.triggered",
  "title": "Alert: Failures",
  "text": "Failure rate is 40.0% (2 of 5) over the last 15 min.",
  "project": { "id": "…", "name": "Production" },
  "rule": { "id": "…", "name": "Failures", "type": "error_rate" },
  "value": 0.4,
  "url": "https://agentpulse.example.com/p/…/alerts",
  "timestamp": "2026-01-01T12:00:00.000Z"
}
```

Headers `X-AgentPulse-Timestamp` and `X-AgentPulse-Signature: sha256=<hex>`, where the signature is HMAC-SHA256 of `"<timestamp>.<raw body>"` with the channel's signing secret. Reject requests whose timestamp is more than a few minutes old.

```ts
import crypto from "node:crypto";
const expected = "sha256=" + crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
const valid = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader));
```

### Health

`GET /api/health` returns `{ "status": "ok" }` when the database is reachable, otherwise 503.
