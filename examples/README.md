# Examples

Start AgentPulse (`docker compose up -d` in the repository root), create an API key in the dashboard, then:

```bash
export AGENTPULSE_API_KEY=ap_live_...
export AGENTPULSE_ENDPOINT=http://localhost:3000
```

| Example | Run | Needs a model API key |
| --- | --- | --- |
| `basic-agent` (TypeScript) | `pnpm install && pnpm --filter @aijacob/agentpulse build && pnpm --filter @agentpulse/example-basic-agent start` | No |
| `openai-agent` (TypeScript) | `OPENAI_API_KEY=... pnpm --filter @agentpulse/example-openai-agent start` | Yes (OpenAI or compatible) |
| `python-agent` | `pip install ./sdks/python && python examples/python-agent/agent.py` | No |
| `langchain-agent` | `pip install ./sdks/python langchain-core && python examples/langchain-agent/agent.py` | No (optional with `OPENAI_API_KEY` and `langchain-openai`) |

On Windows PowerShell, set variables with `$env:AGENTPULSE_API_KEY = "ap_live_..."`.
