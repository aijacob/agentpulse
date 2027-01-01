# Changelog

All notable changes to AgentPulse are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/). Before 1.0, minor versions may contain breaking changes; they are called out under **Changed**.

## [Unreleased]

## [0.1.1] - 2026-12-28

The server only. The TypeScript and Python SDKs have no changes and stay at 0.1.0.

### Security

- Webhook, Slack and Discord channels refuse a destination written as a private or reserved IP address. The existing check ran during the DNS lookup, which Node skips when the host is already an address.

### Fixed

- Email redaction stays quick on one long unbroken word, such as encoded data. It used to hold up the server for everyone. It also redacts the leading punctuation of an address.

## [0.1.0] - 2026-12-21

### Changed

- The TypeScript SDK is published on npm as `@aijacob/agentpulse` (was `@agentpulse/sdk`) and the Python SDK on PyPI as `aijacob-agentpulse` (imports as `agentpulse`).

### Added

- First public version.
- Self-hosted server (Next.js + PostgreSQL) with Docker Compose deployment.
- Ingestion: batch JSON API (`/api/v1/ingest`) and OTLP/HTTP JSON (`/api/v1/otlp/v1/traces`) with GenAI semantic conventions; idempotent upserts; per-key rate limits and body size limits.
- Server-side redaction, payload capture switch, payload truncation, retention, export (NDJSON) and deletion.
- Dashboard: overview, agents, trace explorer and trace timeline, LLM usage, costs and budgets, grouped errors, live activity (SSE), alerts, integrations, API keys, settings, onboarding, demo project.
- Alerts: failure rate, latency, budget, inactivity, token spike and repeated-error rules; Slack, Discord, email and signed webhook channels; retries and delivery log.
- Accounts: Argon2id passwords, sessions, roles (viewer, member, admin, owner), invite links, account lockout, audit log.
- TypeScript SDK `@agentpulse/sdk` with OpenAI and Anthropic integrations, including streaming.
- Python SDK `agentpulse` with OpenAI, Anthropic and LangChain integrations (LangGraph works through the LangChain handler), sync and async.
- Examples, documentation, CI, Dependabot and release workflow.
- Integration guides for OpenAI, Anthropic, LangChain, LangGraph, OpenTelemetry and custom agents; FAQ and docs index; `llms.txt`.
- Landing page metadata for search and link previews (OpenGraph, JSON-LD, `robots.txt`); dashboard pages are `noindex`.

[Unreleased]: https://github.com/aijacob/agentpulse/commits/main
