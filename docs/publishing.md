# Publishing the repository to GitHub

These steps are for the maintainer, Athul Iyju Jacob, to publish `aijacob/agentpulse` for the first time. Nothing in this repository pushes, publishes or changes GitHub settings on its own.

## 1. Before the first push

- `SECURITY.md` relies on GitHub private vulnerability reporting, so enable it (step 4). Add a monitored security address there if you want a second channel.
- Optionally add a contact for Code of Conduct reports in `CODE_OF_CONDUCT.md`.

## 2. Create the repository and push

With the [GitHub CLI](https://cli.github.com) signed in as `aijacob`.

**PowerShell (Windows):**

```powershell
cd agentpulse
git init -b main
git add -A
git commit -m "feat: AgentPulse v0.1.0, open-source observability for AI agents"
gh repo create aijacob/agentpulse --public --source . --push
```

**bash / Git Bash / macOS / Linux:**

```bash
cd agentpulse
git init -b main
git add -A
git commit -m "feat: AgentPulse v0.1.0, open-source observability for AI agents"
gh repo create aijacob/agentpulse --public --source . --push
```

If you prefer to review it privately first, use `--private` and switch to public later in Settings.

## 3. Description, topics, features and labels

One script sets the repository description, website, 20 topics, merge settings, Discussions and the issue labels (the same set as `.github/labels.yml`). Read it first; it only edits `aijacob/agentpulse`.

```powershell
# PowerShell
./scripts/configure-github.ps1
```

```bash
# bash
./scripts/configure-github.sh
```

What it sets, so you can also do it by hand in **Settings**:

- **Description** (shown in search results and link previews): "Open-source, self-hosted observability for AI agents and LLM apps. Trace agent runs, LLM and tool calls, tokens and costs; group errors; get alerts. TypeScript and Python SDKs, OpenTelemetry, LangChain and LangGraph."
- **Website**: `https://www.athuliyjujacob.com` (change it to a docs or demo site later if you deploy one).
- **Topics** (GitHub allows 20): `ai-agents`, `llm`, `observability`, `llm-observability`, `ai-observability`, `agent-monitoring`, `llm-monitoring`, `llmops`, `tracing`, `opentelemetry`, `langchain`, `langgraph`, `openai`, `anthropic`, `developer-tools`, `self-hosted`, `open-source`, `debugging`, `python`, `typescript`.

## 4. Repository settings the script cannot set

In **Settings** on GitHub:

- **General, Social preview**: upload `docs/assets/social-preview.png` (1280×640). This is the image shown when the repository link is shared on social sites and chat apps.
- **General, Features**: check that Discussions is on, then create the categories **Q&A**, **Ideas** and **Show and tell** (the forms in `.github/DISCUSSION_TEMPLATE/` match those names: `q-a`, `ideas`, `show-and-tell`).
- **Code security**: enable private vulnerability reporting, Dependabot alerts and security updates, secret scanning and push protection, and CodeQL (the workflow is already in `.github/workflows/codeql.yml`).
- **Branches**: protect `main`: require pull requests, require the `CI` checks to pass, block force pushes.
- **Actions, General**: allow GitHub Actions; workflow permissions "Read repository contents".
- **About panel**: tick "Releases" and "Packages" only once they exist.

## Discoverability notes

- The README's first paragraph, the description and the topics are what GitHub search and search engines index most. Keep them accurate when features change.
- `llms.txt` at the root summarises the project for AI assistants and crawlers that read it. Update its links when docs move.
- `CITATION.cff` enables GitHub's "Cite this repository" button.
- npm `keywords` (`packages/sdk-typescript/package.json`) and PyPI `keywords` and classifiers (`sdks/python/pyproject.toml`) are used by those registries' search once the packages are published.
- If you deploy a public instance or demo, set `APP_URL` so the landing page emits correct canonical, OpenGraph and JSON-LD metadata. Only the landing and about pages are indexable; everything else sends `noindex` and is disallowed in `robots.txt`.

## 5. First release

Follow [release-checklist.md](release-checklist.md). Tagging `v0.1.0` runs CI and creates a draft release with an SBOM; you review and publish it. Publishing the npm and PyPI packages is a separate, manual step described there. Until those packages exist, the README tells users to install the SDKs from the repository.
