# Threat model

This threat model was written before implementation and is kept up to date with the code. It covers a self-hosted AgentPulse instance.

## Assets

1. **Trace payloads**: prompts, model responses, tool inputs and outputs. These can contain personal data, customer data and secrets that leaked into prompts.
2. **Credentials**: user passwords, session tokens, AgentPulse API keys, notification channel secrets (webhook URLs, Slack and Discord webhook URLs, SMTP credentials).
3. **Integrity of analytics**: cost, error and latency numbers people make decisions on.
4. **Availability** of the ingestion endpoint (instrumented applications should never be slowed down by it).

## Actors

| Actor | Capability |
| --- | --- |
| Anonymous internet user | Can reach the instance if the operator exposes it |
| Holder of an API key | Can write telemetry into one project |
| Authenticated viewer / member / admin / owner | Graduated access within their organisation |
| Malicious tenant | Has a legitimate account in another organisation on the same instance |
| Compromised instrumented app | Can send arbitrary telemetry with a valid key |

## Threats and controls

| # | Threat | Control | Where |
| --- | --- | --- | --- |
| T1 | Credential stuffing / brute force on login | Argon2id hashing, per-IP rate limit, account lock after 10 failures for 15 minutes, generic error messages | `server/auth` |
| T2 | Session theft | Random 256-bit tokens, only the SHA-256 hash is stored, httpOnly + SameSite=Lax cookies, Secure when served over HTTPS, server-side expiry and logout | `apps/web/src/server/auth/session.ts` |
| T3 | CSRF against cookie-authenticated API | SameSite=Lax plus an Origin check on every state-changing request | `server/http/guard.ts` |
| T4 | Cross-tenant read or write | Every data access goes through `requireProjectAccess`, trace and span keys include `project_id`, integration tests for isolation | `server/authz.ts` |
| T5 | Privilege escalation inside an organisation | Role checks per endpoint (viewer < member < admin < owner), owners cannot be removed by admins, audit log | `server/authz.ts` |
| T6 | API key leakage | Keys hashed with SHA-256 (keys are 192-bit random, so a slow hash is unnecessary), shown once, prefix shown for identification, revoke, expiry, `last_used_at` | `server/apikeys.ts` |
| T7 | Sensitive data in traces | Payload capture switch, built-in redaction of common secret patterns, configurable sensitive keys, truncation, retention, export, delete | `@agentpulse/shared/redact` |
| T8 | Stored XSS through trace payloads | Payloads are rendered as text by React, never as HTML; strict Content-Security-Policy with per-request nonce | `proxy.ts`, `components/data-views.tsx` (JsonView) |
| T9 | SQL injection | Parameterised queries through Drizzle; no string-built SQL with user input | everywhere |
| T10 | Ingestion abuse / DoS | Body size limit before parsing, batch size limit, per-key rate limit, zod validation, payload truncation | `server/ingest` |
| T11 | SSRF through webhooks | Destination resolved and checked at connect time; private, loopback, link-local and metadata addresses refused unless `AGENTPULSE_ALLOW_PRIVATE_WEBHOOKS=true`; 10 s timeout; no redirects | `server/notify/safe-http.ts` |
| T12 | Secrets at rest | Channel configs encrypted with AES-256-GCM, key derived with HKDF from `AGENTPULSE_SECRET`; provider API keys are never collected | `server/crypto.ts` |
| T13 | Secrets in logs | No request bodies or auth headers are logged; errors are logged with messages only | `server/log.ts` |
| T14 | Container escape impact | Non-root user, read-only friendly image, no extra capabilities, PostgreSQL not published | `docker/`, `docker-compose.yml` |
| T15 | Supply chain | Lockfile, Dependabot, dependency review, CodeQL, `pnpm audit` and `pip-audit` in CI, SBOM on release | `.github/` |
| T16 | Unintended public exposure | Compose binds to `127.0.0.1`, sign-up closes after the first account, deployment guide covers TLS and reverse proxies | `docs/deployment.md` |

## Accepted risks (v0.x)

- The ingestion rate limiter is per process. Behind several replicas the effective limit multiplies.
- DNS rebinding between the SSRF check and the connection is mitigated by validating at connect time, but the instance operator should still run AgentPulse in a network segment without sensitive internal services.
- Style attributes require `style-src 'unsafe-inline'` because the charting library sets inline styles.
- AgentPulse has not had an external security audit.
