# Applies the repository description, homepage, topics and labels to aijacob/agentpulse.
# Requires the GitHub CLI (`gh auth login`). Safe to run more than once.
param([string]$Repo = "aijacob/agentpulse")
$ErrorActionPreference = "Stop"

$Description = "Open-source, self-hosted observability for AI agents and LLM apps. Trace agent runs, LLM and tool calls, tokens and costs; group errors; get alerts. TypeScript and Python SDKs, OpenTelemetry, LangChain and LangGraph."
$Homepage = "https://www.athuliyjujacob.com"

# GitHub allows at most 20 topics.
$Topics = @(
  "ai-agents", "llm", "observability", "llm-observability", "ai-observability",
  "agent-monitoring", "llm-monitoring", "llmops", "tracing", "opentelemetry",
  "langchain", "langgraph", "openai", "anthropic", "developer-tools",
  "self-hosted", "open-source", "debugging", "python", "typescript"
)

gh repo edit $Repo --description $Description --homepage $Homepage `
  --enable-discussions --enable-issues --enable-wiki=false `
  --delete-branch-on-merge --enable-squash-merge --enable-merge-commit=false

$topicArgs = @()
foreach ($t in $Topics) { $topicArgs += @("--add-topic", $t) }
gh repo edit $Repo @topicArgs

$Labels = @(
  @("bug", "d73a4a", "Something is not working"),
  @("enhancement", "a2eeef", "New feature or request"),
  @("integration", "8b7bff", "Framework, provider or exporter support"),
  @("good first issue", "7057ff", "Good for newcomers"),
  @("help wanted", "008672", "Extra attention is needed"),
  @("needs-triage", "e8b04b", "Waiting for a maintainer to look"),
  @("security", "b60205", "Security hardening (not vulnerability reports)"),
  @("documentation", "0075ca", "Docs improvements"),
  @("sdk-typescript", "5aa9f0", "TypeScript SDK"),
  @("sdk-python", "3fb68b", "Python SDK"),
  @("question", "d876e3", "Further information is requested")
)
foreach ($l in $Labels) {
  gh label create $l[0] --repo $Repo --color $l[1] --description $l[2] --force | Out-Null
}

Write-Host "Done. Upload docs/assets/social-preview.png under Settings > General > Social preview (the API does not support it)."
