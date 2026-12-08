# Troubleshooting

## The server does not start

- **`Invalid AgentPulse configuration`**: the message names the variable. `DATABASE_URL` is required; `AGENTPULSE_SECRET` must be at least 32 characters; `APP_URL` must be a full URL.
- **`Database migration failed`**: the database is unreachable or the user cannot create tables. Check `docker compose logs db` and the credentials.
- **Container keeps restarting on a read-only filesystem**: make sure the `tmpfs` entries from `docker-compose.yml` are present if you use your own Compose file.

## No data appears

1. Check the SDK has a key: the SDKs are a no-op without `AGENTPULSE_API_KEY`. In TypeScript, `pulse.enabled` tells you.
2. Check the endpoint: `AGENTPULSE_ENDPOINT` must be the base URL (`http://localhost:3000`), not the ingest path.
3. Short-lived scripts must flush: call `await pulse.shutdown()` (TypeScript) or `pulse.shutdown()` (Python) before exiting.
4. Turn on SDK debug output: `new AgentPulse({ debug: true })` or `AgentPulse(debug=True)`.
5. Send a test event with `curl` (see the HTTP example on the Integrations page) and read the response: `rejected` lists invalid events with the reason.
6. Check the time range: data appears under the time it started.

## `401 Missing, invalid, expired or revoked API key`

The key was revoked, has expired, belongs to a different instance, or is missing the `Bearer ` prefix. Create a new key under API keys.

## `429 Rate limit exceeded`

The key sent more than `AGENTPULSE_INGEST_RATE_LIMIT` requests in a minute. The SDKs retry automatically using `Retry-After`. Raise the limit or increase the SDK batch size.

## `413 Request body exceeds ...`

Lower the SDK `maxBatchSize` / `max_batch_size`, or raise `AGENTPULSE_MAX_BODY_BYTES`. Very large payloads are truncated by the server anyway.

## OpenTelemetry spans are rejected with 415

Only JSON encoding is supported in v0.1. Set `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL=http/json`.

## Costs show $0

No price is configured for the model, and the SDK did not report a cost. Add prices under Settings → Model pricing; existing data is recalculated. See [pricing.md](pricing.md).

## Live activity says "Connecting…"

A proxy is buffering Server-Sent Events. Disable response buffering for `/api/projects/*/live` (AgentPulse sends `X-Accel-Buffering: no`, which nginx honours).

## Alerts do not arrive

- Check the delivery log on the Alerts page: it shows the HTTP status or error for each attempt.
- Webhooks to private or loopback addresses are blocked unless `AGENTPULSE_ALLOW_PRIVATE_WEBHOOKS=true`.
- Email needs `SMTP_URL` and `SMTP_FROM`.
- Rules are checked every minute by the worker; check `AGENTPULSE_WORKER` is not `false` on every replica.

## "This account is temporarily locked"

Ten failed logins lock an account for 15 minutes. Wait, or have an operator clear `locked_until` for the user in the database.

## Forgot the owner password

There is no email-based reset in v0.1. An operator with database access can set a new Argon2id hash, or another owner can remove and re-invite the account.
