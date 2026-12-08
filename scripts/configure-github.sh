#!/usr/bin/env bash
# Applies the repository description, homepage and topics to aijacob/agentpulse.
# Requires the GitHub CLI (`gh auth login`). Safe to run more than once.
set -euo pipefail
REPO="${1:-aijacob/agentpulse}"

DESCRIPTION="Open-source, self-hosted observability for AI agents and LLM apps. Trace agent runs, LLM and tool calls, tokens and costs; group errors; get alerts. TypeScript and Python SDKs, OpenTelemetry, LangChain and LangGraph."
HOMEPAGE="https://www.athuliyjujacob.com"

# GitHub allows at most 20 topics.
TOPICS=(
  ai-agents llm observability llm-observability ai-observability
  agent-monitoring llm-monitoring llmops tracing opentelemetry
  langchain langgraph openai anthropic developer-tools
  self-hosted open-source debugging python typescript
)

gh repo edit "$REPO" --description "$DESCRIPTION" --homepage "$HOMEPAGE" \
  --enable-discussions --enable-issues --enable-wiki=false \
  --delete-branch-on-merge --enable-squash-merge --enable-merge-commit=false
args=()
for t in "${TOPICS[@]}"; do args+=(--add-topic "$t"); done
gh repo edit "$REPO" "${args[@]}"

# Labels used by the issue templates and CONTRIBUTING.md.
while IFS='|' read -r name color desc; do
  gh label create "$name" --repo "$REPO" --color "$color" --description "$desc" --force >/dev/null
done <<'LABELS'
bug|d73a4a|Something is not working
enhancement|a2eeef|New feature or request
integration|8b7bff|Framework, provider or exporter support
good first issue|7057ff|Good for newcomers
help wanted|008672|Extra attention is needed
needs-triage|e8b04b|Waiting for a maintainer to look
security|b60205|Security hardening (not vulnerability reports)
documentation|0075ca|Docs improvements
sdk-typescript|5aa9f0|TypeScript SDK
sdk-python|3fb68b|Python SDK
question|d876e3|Further information is requested
LABELS

echo "Done. Upload docs/assets/social-preview.png under Settings > General > Social preview (the API does not support it)."
