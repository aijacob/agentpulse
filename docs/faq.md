# Frequently asked questions

### What is AgentPulse?

An open-source, self-hosted observability platform for AI agents and LLM applications. It records every agent execution as a trace of agent, LLM, tool, retrieval and HTTP steps, with tokens, cost, latency and errors on each step, and adds dashboards, grouped errors, a live activity stream and alerts.

### How is agent observability different from normal APM or logging?

An agent run is a tree of non-deterministic steps: model calls, tool calls, retries and loops. Generic APM sees HTTP requests and database queries; it does not know what a prompt, a completion, a token or a tool call is. AgentPulse models those directly, so you can ask "which step failed", "how much did this run cost", "which model is slow" and "why did this agent loop".

### Is it free? What is the license?

Yes. AgentPulse is licensed under Apache-2.0 and there is no paid tier. You run it on your own infrastructure.

### Does my data leave my servers?

No. AgentPulse has no telemetry and makes no outbound calls except the alert notifications you configure (Slack, Discord, email, webhooks). Prompts and responses stay in your PostgreSQL database. See [data-collection.md](data-collection.md).

### Which frameworks and providers are supported?

TypeScript and Python SDKs; OpenAI and Anthropic wrappers (both languages, including streaming and OpenAI-compatible APIs); a LangChain callback handler that also traces LangGraph; OpenTelemetry GenAI spans over OTLP/HTTP JSON; and a plain HTTP API. CrewAI, AutoGen and LangChain.js handlers are planned; until then, use manual spans or OpenTelemetry. See the [integration guides](README.md#integration-guides).

### How do I trace a LangGraph agent?

Pass `AgentPulseCallbackHandler` in the run config: `app.invoke(state, config={"callbacks": [handler]})`. Each node becomes a span. See [integrations/langgraph.md](integrations/langgraph.md).

### Can I use it with OpenTelemetry instead of the SDKs?

Yes. Export to `/api/v1/otlp/v1/traces` with JSON encoding, directly from Node.js or through an OpenTelemetry Collector for other languages. See [integrations/opentelemetry.md](integrations/opentelemetry.md).

### How does it calculate LLM costs?

Two ways, kept separate: costs your SDK or gateway reports, and estimates from token counts multiplied by prices you configure per model. AgentPulse ships without bundled prices on purpose, so estimates never rely on stale numbers. See [pricing.md](pricing.md).

### Can I hide prompts and responses?

Yes, at three levels: turn off payload capture per project, configure redaction (secrets, emails, your own field names), or drop or scrub data in the SDK with `capturePayloads: false` or a `redact` hook before it leaves your process.

### How much does it slow down my agent?

The SDKs never block your code on the network: events go into an in-memory queue and are sent in batches by a background timer (TypeScript) or thread (Python). The cost per span is creating a small object and serialising its payload. No benchmark numbers are published yet.

### What happens if AgentPulse is down?

Your application keeps running. The SDKs retry with backoff, keep up to 10,000 events in memory (configurable), drop the oldest beyond that, and report failures through `onError` / `on_error`. They never throw into your code.

### How do I run it in production?

Behind TLS, with `APP_URL`, a strong `AGENTPULSE_SECRET`, closed sign-up and PostgreSQL on a private network. Follow the checklist in [deployment.md](deployment.md).

### Does it support multiple teams and projects?

Yes. Organizations contain projects; each project has its own API keys, settings, prices and alerts. Members have roles (viewer, member, admin, owner) and join through single-use invite links.

### Can I run more than one replica?

Yes. The worker uses a PostgreSQL advisory lock and live events use `LISTEN/NOTIFY`, so replicas cooperate. The ingestion rate limit is per process; see [deployment.md](deployment.md#running-several-replicas).

### Is it production-ready?

It is v0.1 alpha: the features work end to end and are tested, but APIs may change before 1.0 and there has been no external security audit. See [ROADMAP.md](../ROADMAP.md).

### Who maintains it?

AgentPulse is an open-source project created and maintained by [Athul Iyju Jacob](https://www.athuliyjujacob.com) ([@aijacob](https://github.com/aijacob)). Contributions are welcome; see [CONTRIBUTING.md](../CONTRIBUTING.md).
