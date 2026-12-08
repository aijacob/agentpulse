# Configuration

AgentPulse is configured with environment variables. Empty values are treated as unset. An invalid value stops the server at start with a message naming the variable.

| Variable | Default | Description |
| --- | --- | --- |
| `DATABASE_URL` | required | PostgreSQL connection string. PostgreSQL 14 or newer. |
| `AGENTPULSE_SECRET` | generated | At least 32 characters. Encrypts notification channel secrets (AES-256-GCM, key derived with HKDF). When unset, a random secret is created on first start in `AGENTPULSE_DATA_DIR/secret.key` with mode 0600. |
| `AGENTPULSE_DATA_DIR` | `.data` (`/data` in Docker) | Where the generated secret is stored. |
| `APP_URL` | derived from the request | Public URL. Used for invite and alert links, `Secure` cookies and the CSRF origin check. Set it in any non-local deployment. |
| `AGENTPULSE_ALLOW_SIGNUP` | `first-user` | `first-user`: only the first account can sign up. `true`: anyone who can reach the instance can create an account and organization. `false`: nobody (the first account can still be created). |
| `AGENTPULSE_TRUST_PROXY` | `false` | Read client IPs from `X-Forwarded-For` / `X-Real-IP`. Enable only behind your own proxy. |
| `AGENTPULSE_WORKER` | `true` | Run the background worker (alerts, notification retries, retention) in this process. |
| `AGENTPULSE_AUTO_MIGRATE` | `true` | Apply pending database migrations on start. |
| `MIGRATIONS_DIR` | auto | Location of the SQL migrations. Set in the Docker image. |
| `AGENTPULSE_MAX_BODY_BYTES` | `1048576` | Maximum ingestion request size. |
| `AGENTPULSE_INGEST_RATE_LIMIT` | `1200` | Ingestion requests per minute per API key, per process. |
| `AGENTPULSE_ALLOW_PRIVATE_WEBHOOKS` | `false` | Allow webhooks to private, loopback and link-local addresses, and plain `http://`. For local development only. |
| `SMTP_URL` | | SMTP connection URL for email alerts, e.g. `smtp://user:pass@smtp.example.com:587`. |
| `SMTP_FROM` | | Sender address for email alerts. |
| `SESSION_TTL_DAYS` | `14` | Dashboard session lifetime. |
| `AGENTPULSE_DEBUG` | | `true` enables debug logs. |
| `PORT`, `HOSTNAME` | `3000`, `0.0.0.0` (Docker) | Standard Next.js server settings. |

Docker Compose additionally reads `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` and `AGENTPULSE_PORT` from your shell or a `.env` file next to `docker-compose.yml`.

## SDK configuration

Both SDKs read:

| Variable | Description |
| --- | --- |
| `AGENTPULSE_API_KEY` | Project API key. Without it the SDK is a no-op. |
| `AGENTPULSE_ENDPOINT` | Base URL of the server, default `http://localhost:3000`. |
| `AGENTPULSE_ENVIRONMENT` | Default agent environment, default `development`. |

## Project settings (in the dashboard)

Per project, under Settings: payload capture, secret and email redaction, extra sensitive field names, retention days, maximum payload size and model prices. See [data-collection.md](data-collection.md) and [pricing.md](pricing.md).
