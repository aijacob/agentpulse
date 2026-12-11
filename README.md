<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg">
    <img src="docs/assets/logo-light.svg" alt="AgentPulse logo" width="280">
  </picture>
</p>

<h3 align="center">Open-source observability for AI agents and LLM apps</h3>

<p align="center">
  Trace every agent run. Inspect every LLM and tool call. Track tokens and cost. Catch failures before your users do.<br>
  Self-hosted, Apache-2.0, and your prompts never leave your infrastructure.
</p>

<p align="center">
  <a href="https://github.com/aijacob/agentpulse/actions/workflows/ci.yml"><img src="https://github.com/aijacob/agentpulse/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="https://github.com/aijacob/agentpulse/actions/workflows/codeql.yml"><img src="https://github.com/aijacob/agentpulse/actions/workflows/codeql.yml/badge.svg" alt="CodeQL status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-8b7bff" alt="License: Apache-2.0"></a>
  <a href="ROADMAP.md"><img src="https://img.shields.io/badge/status-v0.1%20alpha-e8b04b" alt="Status: v0.1 alpha"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A522.12-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22.12 or newer">
  <img src="https://img.shields.io/badge/python-3.9%E2%80%933.13-3776ab?logo=python&logoColor=white" alt="Python 3.9 to 3.13">
  <a href="https://opentelemetry.io/docs/specs/semconv/gen-ai/"><img src="https://img.shields.io/badge/OpenTelemetry-GenAI-425cc7?logo=opentelemetry&logoColor=white" alt="OpenTelemetry GenAI semantic conventions"></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-3fb950" alt="Pull requests welcome"></a>
</p>

<p align="center">
  <a href="#quick-start"><b>Quick start</b></a> |
  <a href="#integrations">Integrations</a> |
  <a href="docs/README.md">Docs</a> |
  <a href="docs/api.md">API</a> |
  <a href="docs/faq.md">FAQ</a> |
  <a href="ROADMAP.md">Roadmap</a>
</p>

<p align="center">
  <img src="docs/assets/demo.gif" alt="AgentPulse walkthrough: overview dashboard, trace list, trace waterfall with span details, cost intelligence, grouped errors and the live activity stream" width="880">
  <br>
  <sub>Recorded against the built-in demo project (generated sample data) and the <code>basic-agent</code> example streaming into live activity.</sub>
</p>

---

## Why AgentPulse

An agent run is not one request. It is a chain of model calls, tool calls, retrievals and retries that can fail halfway, loop, or quietly spend money. Logs show fragments, and generic APM does not know what a prompt, a token or a tool call is.

AgentPulse records each execution as a **trace**: a tree of agent, LLM, tool, retrieval and HTTP spans with inputs, outputs, tokens, cost, latency and errors on every step. On top of that you get dashboards, cost budgets, grouped errors, a live activity stream and alerts. It is one container plus PostgreSQL, so you can run it on a laptop or a small VM.

**Use it to answer questions like:**

- Why did this agent run fail, and at which step?
- Which agent, model or customer is driving our LLM bill this week?
- Is the p95 latency of our model calls getting worse?
- Are we hitting provider rate limits, and how often?
- Did a prompt change make the agent loop or call tools more?
- Is anything running at all right now?

## Features

| Capability | What you get |
| --- | --- |
| 🔍 **Agent tracing** | Every run as a hierarchical timeline (waterfall) of agent, LLM, tool, function, retrieval and HTTP spans, with inputs, outputs, metadata, tokens and errors. Search and filter by agent, environment, status, model and duration. |
| 📊 **Overview dashboard** | Executions, success and error rates, active agents, LLM requests, tokens, latency and spend over any range from 15 minutes to 30 days, with agent rankings, model usage and error distribution. |
| 🤖 **LLM monitoring** | Requests, prompt and completion tokens, average and p50 / p95 / p99 latency, failures and rate limits by provider and model. |
| 💸 **LLM cost tracking** | Spend by day, agent, model, provider, end user and execution. Provider-reported and estimated costs are kept separate everywhere. Daily, monthly and per-agent budgets with alerts. |
| 🧯 **Error monitoring** | Errors grouped by type and normalised message, classified (rate limit, timeout, invalid response, LLM failure, tool failure, exception), with stack traces and links to every trace where they happened. |
| ⚡ **Live activity** | A real-time stream (Server-Sent Events) of executions, model calls, tool calls and failures, filterable by agent, environment, event type and status. |
| 🔔 **Alerts** | Failure rate, latency, budget, inactivity, token spikes and repeated errors, delivered to Slack, Discord, email or signed webhooks, with retries and a delivery log. |
| 🧩 **Agent management** | Agents register from their first trace. Per-agent analytics, environments (development, staging, production), archiving. |
| 🔐 **Privacy built in** | Server-side redaction before storage, optional payload capture, retention, export and delete. Teams, roles and an audit log. |

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screenshots/trace.png" alt="Trace waterfall with span details, tokens and cost"><p align="center"><sub>Trace waterfall with span inputs, outputs, tokens and cost</sub></p></td>
    <td width="50%"><img src="docs/assets/screenshots/costs.png" alt="LLM cost dashboard by model, agent and day"><p align="center"><sub>Cost by day, model, agent and user, with budgets</sub></p></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/assets/screenshots/llm.png" alt="LLM monitoring with latency percentiles and token usage by model"><p align="center"><sub>LLM latency percentiles, tokens and failures by model</sub></p></td>
    <td width="50%"><img src="docs/assets/screenshots/errors.png" alt="Grouped errors with categories and occurrences"><p align="center"><sub>Errors grouped by cause and linked to traces</sub></p></td>
  </tr>
</table>

## Quick start

You need Docker with Compose v2.

```bash
git clone https://github.com/aijacob/agentpulse.git
cd agentpulse
docker compose up -d
```

Open <http://localhost:3000>, create the first account (it becomes the owner and public sign-up then closes), and follow onboarding: it creates an API key and shows a snippet for your language. To look around before connecting anything, choose **Explore with demo data**; it creates a separate project clearly labelled as demo.

Then send your first traces with the example agent (needs Node.js 22.12+ and pnpm, but no model API key):

```bash
pnpm install
cd examples/basic-agent
AGENTPULSE_API_KEY=ap_live_... pnpm start
```

The dashboard listens on `127.0.0.1` only. Read [docs/deployment.md](docs/deployment.md) before exposing it to a network.

<details>
<summary><b>Windows (PowerShell)</b></summary>

```powershell
git clone https://github.com/aijacob/agentpulse.git
cd agentpulse
docker compose up -d

pnpm install
cd examples\basic-agent
$env:AGENTPULSE_API_KEY = "ap_live_..."
pnpm start
```
</details>

<details>
<summary><b>Run from source for development</b></summary>

Requires Node.js 22.12+, pnpm 10 and PostgreSQL 14+.

```bash
pnpm install
cp .env.example apps/web/.env.local        # set DATABASE_URL
pnpm dev                                   # migrations run on start
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for tests and the development database.
</details>

## Instrument your agent

### TypeScript

`@agentpulse/sdk` is not on npm yet, so build it from this repository and install the packed file. Imports stay the same once it is published.

```bash
git clone --depth 1 https://github.com/aijacob/agentpulse
cd agentpulse/packages/sdk-typescript
npm install && npm run build && npm pack   # writes agentpulse-sdk-0.1.0.tgz
cd /path/to/your-project
npm install /path/to/agentpulse/packages/sdk-typescript/agentpulse-sdk-0.1.0.tgz
```

```ts
import OpenAI from "openai";
import { AgentPulse } from "@agentpulse/sdk";
import { observeOpenAI } from "@agentpulse/sdk/openai";

const pulse = new AgentPulse({ apiKey: process.env.AGENTPULSE_API_KEY, endpoint: "http://localhost:3000" });
const openai = observeOpenAI(new OpenAI(), pulse);   // every call becomes an LLM span with tokens and cost
const agent = pulse.agent({ name: "Support agent" });
const lookupOrder = async (id: string) => ({ id, status: "shipped" });

await agent.trace(async (trace) => {
  const order = await trace.withSpan({ name: "lookup_order", type: "tool" }, () => lookupOrder("A-1042"));
  await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: `Summarise this order: ${JSON.stringify(order)}` }],
  });
});

await pulse.shutdown();
```

Spans created anywhere inside a trace, including nested async calls, become its children. Full reference: [packages/sdk-typescript/README.md](packages/sdk-typescript/README.md).

### Python

```bash
pip install "agentpulse @ git+https://github.com/aijacob/agentpulse#subdirectory=sdks/python"
```

The name `agentpulse` on PyPI belongs to a different project, so install from this repository as shown rather than with a bare `pip install agentpulse`.

```python
from agentpulse import AgentPulse

pulse = AgentPulse()  # reads AGENTPULSE_API_KEY and AGENTPULSE_ENDPOINT
agent = pulse.agent("Support agent")

@pulse.observe(type="tool")
def lookup_order(order_id: str) -> dict:
    return {"id": order_id, "status": "shipped"}

with agent.trace("handle-ticket", input={"ticket": "Where is my order?"}) as trace:
    order = lookup_order("A-1042")
    with trace.span("draft-reply", type="llm", model="gpt-4o-mini", provider="openai") as span:
        span.set_usage(prompt_tokens=412, completion_tokens=38)
        span.set_output("Your order shipped yesterday.")

pulse.shutdown()
```

Decorators, `async`, OpenAI, Anthropic and LangChain integrations: [sdks/python/README.md](sdks/python/README.md).

## Integrations

| Integration | TypeScript | Python | Guide |
| --- | :---: | :---: | --- |
| OpenAI (and OpenAI-compatible APIs) | ✅ | ✅ | [docs/integrations/openai.md](docs/integrations/openai.md) |
| Anthropic | ✅ | ✅ | [docs/integrations/anthropic.md](docs/integrations/anthropic.md) |
| LangChain | | ✅ | [docs/integrations/langchain.md](docs/integrations/langchain.md) |
| LangGraph | | ✅ | [docs/integrations/langgraph.md](docs/integrations/langgraph.md) |
| OpenTelemetry (GenAI semantic conventions) | ✅ | via Collector | [docs/integrations/opentelemetry.md](docs/integrations/opentelemetry.md) |
| Custom agents and plain HTTP | ✅ | ✅ | [docs/integrations/custom-agents.md](docs/integrations/custom-agents.md) |
| CrewAI, AutoGen, LangChain.js | planned | planned | [ROADMAP.md](ROADMAP.md) |

Missing your framework? [Request an integration](https://github.com/aijacob/agentpulse/issues/new?template=integration_request.yml) or use manual spans in the meantime.

### Examples

| Example | What it shows |
| --- | --- |
| [examples/basic-agent](examples/basic-agent) | TypeScript, simulated model calls, error capture. No model key needed. |
| [examples/openai-agent](examples/openai-agent) | TypeScript tool-calling agent on the OpenAI API or any compatible API. |
| [examples/python-agent](examples/python-agent) | Python decorators and asyncio. No model key needed. |
| [examples/langchain-agent](examples/langchain-agent) | LangChain chain traced with the callback handler; runs offline with a fake model. |

## Architecture

```mermaid
flowchart LR
  subgraph app[Your application]
    ts["@agentpulse/sdk<br/>(TypeScript)"]
    py["agentpulse<br/>(Python)"]
    otel[OpenTelemetry<br/>GenAI exporter]
  end
  subgraph server[AgentPulse server: Next.js]
    ingest["/api/v1/ingest"]
    otlp["/api/v1/otlp/v1/traces"]
    pipe[validate, redact, truncate,<br/>cost, group errors]
    ui[Dashboard + REST API]
    sse[Live stream SSE]
    worker[Worker: alerts,<br/>retries, retention]
  end
  db[(PostgreSQL)]
  ts --> ingest
  py --> ingest
  otel --> otlp
  ingest --> pipe
  otlp --> pipe
  pipe --> db
  db -- LISTEN/NOTIFY --> sse
  ui --> db
  worker --> db
  worker --> notify[Slack, Discord,<br/>email, webhooks]
```

One application container and PostgreSQL. No Redis, no message queue, no third-party services, no telemetry. The SDKs batch in the background and never block or crash your agent if AgentPulse is unreachable. Design decisions are explained in [docs/architecture.md](docs/architecture.md).

## Security and privacy

AgentPulse stores prompts, responses and tool payloads, which can contain personal data and secrets. It is built to keep that data under your control:

- **Redaction on the server, before storage**: bearer tokens, provider API keys, JWTs, AWS and GitHub tokens, Luhn-valid card numbers and common sensitive field names (`password`, `api_key`, `authorization`, ...), plus your own field names and optional email redaction.
- **Payload capture switch** per project, payload size limits, configurable retention, NDJSON export, and bulk or single-trace deletion.
- **Accounts**: Argon2id passwords, hashed session tokens in httpOnly cookies, account lockout, role-based access (viewer, member, admin, owner), invite-only sign-up after the first account, audit log of sensitive actions.
- **API keys** are hashed, write-only, revocable and can expire. Webhook and channel secrets are encrypted with AES-256-GCM.
- **Hardening**: per-request nonce Content Security Policy, CSRF origin checks, request size and rate limits, SSRF protection for webhooks, non-root read-only container.

> [!WARNING]
> Never expose your AgentPulse dashboard or ingestion endpoint to the internet without TLS and appropriate authentication and network controls in front of it. The default Compose file listens on localhost only.

See [docs/deployment.md](docs/deployment.md), the [threat model](docs/security/threat-model.md) and [docs/data-collection.md](docs/data-collection.md). To report a vulnerability, follow [SECURITY.md](SECURITY.md).

## Documentation

| Get started | Run it | Understand it |
| --- | --- | --- |
| [Quick start](#quick-start) | [Configuration](docs/configuration.md) | [Architecture](docs/architecture.md) |
| [Integration guides](docs/README.md#integration-guides) | [Deployment and hardening](docs/deployment.md) | [REST, ingestion and OTLP API](docs/api.md) |
| [TypeScript SDK](packages/sdk-typescript/README.md) | [Troubleshooting](docs/troubleshooting.md) | [Pricing and cost estimates](docs/pricing.md) |
| [Python SDK](sdks/python/README.md) | [FAQ](docs/faq.md) | [Data collection](docs/data-collection.md) |

The full index is in [docs/README.md](docs/README.md). A machine-readable summary for AI assistants and search tools is in [llms.txt](llms.txt).

## Roadmap

AgentPulse is at **v0.1 (alpha)**: the features above work end to end and are covered by tests, but APIs may change before 1.0 and there has been no external security audit. Planned work includes native CrewAI and AutoGen integrations, LangChain.js, OTLP protobuf, a queue for high-volume ingestion, table partitioning, SSO, and published npm and PyPI packages. See [ROADMAP.md](ROADMAP.md) for what is done, in progress or planned, and vote with 👍 on issues you care about.

## Contributing

Contributions are welcome: bug reports, integrations, documentation and fixes. Start with [CONTRIBUTING.md](CONTRIBUTING.md), look for issues labelled `good first issue`, and ask questions in [Discussions](https://github.com/aijacob/agentpulse/discussions). By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

Everyone who contributes is listed on the [contributors page](https://github.com/aijacob/agentpulse/graphs/contributors) and credited in the release notes.

## Support the project

If AgentPulse helps you debug an agent or keep an LLM bill in check, a ⭐ on GitHub helps other developers find it. Sharing what you built in [Discussions](https://github.com/aijacob/agentpulse/discussions/categories/show-and-tell) helps too.

## License

[Apache License 2.0](LICENSE). Copyright 2026 Athul Iyju Jacob. Third-party dependencies keep their own licenses. If you use AgentPulse in research, see [CITATION.cff](CITATION.cff).

## Author

**Created by Athul Iyju Jacob**

Independent developer and creator of AgentPulse.

- Website: <https://www.athuliyjujacob.com>
- GitHub: [@aijacob](https://github.com/aijacob)

AgentPulse is an open-source project created and maintained by Athul Iyju Jacob. Community contributors are credited in the git history and release notes.

## Acknowledgements

AgentPulse builds on [Next.js](https://nextjs.org), [React](https://react.dev), [PostgreSQL](https://www.postgresql.org), [Drizzle ORM](https://orm.drizzle.team), [postgres.js](https://github.com/porsager/postgres), [Recharts](https://recharts.org), [Tailwind CSS](https://tailwindcss.com), [Lucide](https://lucide.dev), [Zod](https://zod.dev), [@node-rs/argon2](https://github.com/napi-rs/node-rs) and the [IBM Plex](https://github.com/IBM/plex) typefaces, and follows the [OpenTelemetry GenAI semantic conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/). Product names mentioned in this repository belong to their owners; AgentPulse is not affiliated with or endorsed by them.

<p align="center"><sub>Keywords: AI agent observability, LLM observability, LLM monitoring, agent tracing, LLM tracing, LLMOps, LLM cost tracking, token usage, OpenTelemetry GenAI, LangChain, LangGraph, OpenAI, Anthropic, self-hosted.</sub></p>
