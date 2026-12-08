# Roadmap

Status of each item reflects the code in this repository, not intentions. **Done** means implemented and covered by tests or end-to-end checks; **In progress** means partially implemented; **Planned** means not started.

## v0.1: Foundation

| Item | Status |
| --- | --- |
| Dashboard foundation, design system | Done |
| Authentication (Argon2id, sessions, lockout), invites | Done |
| Organizations, projects, roles | Done |
| API key generation, hashing, revocation, expiry | Done |
| Database schema and migrations | Done |

## v0.2: Observability core

| Item | Status |
| --- | --- |
| Agent registration (automatic and manual), archiving | Done |
| Trace and span ingestion, idempotent upserts | Done |
| Execution history and trace timeline | Done |
| Error capture, grouping and classification | Done |
| Live activity stream (SSE) | Done |

## v0.3: Analytics

| Item | Status |
| --- | --- |
| Token tracking | Done |
| Cost analytics, provider-reported vs estimated | Done |
| Model and provider analytics, latency percentiles | Done |
| Budgets and alerts | Done |
| Performance insights (regressions, anomaly detection) | Planned |

## v0.4: Developer SDKs

| Item | Status |
| --- | --- |
| TypeScript SDK | Done |
| Python SDK | Done |
| Integration examples | Done |
| Published packages on npm and PyPI | Planned |

## v0.5: Advanced integrations

| Item | Status |
| --- | --- |
| OpenAI (TypeScript, Python) | Done |
| Anthropic (TypeScript, Python) | Done |
| LangChain (Python) | Done |
| LangGraph via the LangChain handler | Done |
| OpenTelemetry OTLP/HTTP JSON | Done |
| OpenTelemetry OTLP protobuf and gRPC | Planned |
| LangChain.js handler | Planned |
| Graph-aware LangGraph views | Planned |
| CrewAI | Planned |
| AutoGen | Planned |
| Google Gemini SDK wrapper (Gemini works today through manual spans and OTel) | Planned |

## v1.0: Production release

| Item | Status |
| --- | --- |
| External security review | Planned |
| Ingestion queue and shared rate limiting for multi-replica deployments | Planned |
| Table partitioning for large deployments | Planned |
| SSO (OIDC/SAML) | Planned |
| Prompt and dataset management, evaluations | Planned |
| Stable, versioned public APIs | Planned |
| Complete documentation site | In progress (docs in this repository) |
| Production deployment guidance | In progress (docs/deployment.md) |

Have an idea? Open a feature request. Items move up when someone needs them and can help build them.
