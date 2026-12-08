# What data AgentPulse collects

AgentPulse is self-hosted. Nothing is sent to the project author or any third party: no telemetry, no analytics, no update checks. Next.js telemetry is disabled in the Docker image.

## What your applications send

Through the SDKs, OTLP or the HTTP API, your applications send:

| Data | Stored | Controls |
| --- | --- | --- |
| Timings, status, span structure | always | |
| Agent name, environment, framework, model | always | |
| Token counts, cost, model and provider names | always | |
| Error type, message and stack trace | always, after secret redaction | |
| Inputs and outputs (prompts, responses, tool arguments and results) | when payload capture is on (default) | project setting, SDK `capturePayloads` / `capture_payloads`, SDK `redact` hook |
| Metadata | always, after redaction | SDK `redact` hook |
| End-user and session IDs | when you set them | only send pseudonymous IDs |

The SDKs send only what you or an integration attach to spans. The OpenAI, Anthropic and LangChain integrations record request messages and responses when payload capture is on; turn capture off in the integration options to record only models, tokens, latency and errors.

## What the server does before storing

In order, for every event:

1. **Validation**: malformed events are rejected.
2. **Payload capture**: if off for the project, inputs and outputs are dropped.
3. **Redaction** of inputs, outputs, metadata and error text:
   - values of sensitive keys at any depth (`password`, `secret`, `token`, `api_key`, `authorization`, `cookie`, `private_key`, `client_secret`, `ssn`, `credit_card`, `cvv`, ... plus your own list);
   - secret patterns inside strings: bearer tokens, `sk-...` provider keys, AgentPulse keys, AWS and GitHub tokens, Google API keys, Slack tokens, JWTs, Luhn-valid card numbers;
   - email addresses, if enabled.
4. **Truncation** of payloads larger than the project limit (default 32 KB), keeping a preview.

Redaction is pattern-based. It reduces risk; it cannot recognise every kind of personal data. Prefer not sending sensitive data at all, using the SDK `redact` hook for anything domain-specific.

## Who can see it

Members of the organization that owns the project, according to their role. API keys can write data but never read it.

## How long it is kept

Traces, spans and error groups older than the project's retention period (default 30 days) are deleted hourly. Notification deliveries are kept 30 days and alert history 180 days. Admins can delete single traces, everything before a date, or all trace data, and can export data as NDJSON. Deletions and exports are written to the audit log.

## Accounts

User records hold name, email, an Argon2id password hash, failed login counters and the last login time. Sessions store a SHA-256 hash of the session token, the IP address (when `AGENTPULSE_TRUST_PROXY` is enabled) and the user agent.
