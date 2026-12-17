# Contributing to AgentPulse

Thanks for helping. AgentPulse is an open-source project created and maintained by [Athul Iyju Jacob](https://www.athuliyjujacob.com); contributions from the community are welcome and are credited in the git history and release notes.

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md). Report security issues privately, as described in [SECURITY.md](SECURITY.md), never in a public issue.

## Ways to help

- Report bugs and propose features with the issue templates.
- Pick an issue labelled `good first issue` or `help wanted`.
- Add a framework integration (see [Extension points](docs/architecture.md#7-extension-points)).
- Improve documentation and examples.

For larger changes, open an issue first so the approach can be agreed before you write code.

## Repository layout

| Path | What it is |
| --- | --- |
| `apps/web` | Next.js app: dashboard, REST API, ingestion, SSE, worker |
| `packages/database` | Drizzle schema and SQL migrations |
| `packages/shared` | Ingestion contract, redaction, cost and time helpers |
| `packages/sdk-typescript` | `@aijacob/agentpulse` |
| `sdks/python` | `agentpulse` Python SDK |
| `examples/` | Runnable examples |
| `docs/` | Documentation |

Read [docs/architecture.md](docs/architecture.md) before changing the ingestion pipeline or data model.

## Development setup

Requirements: Node.js 22.12+, pnpm 10 (`corepack enable`), PostgreSQL 14+ (or Docker), Python 3.9+ for the Python SDK.

```bash
pnpm install

# A development database, if you do not have PostgreSQL locally:
docker compose -f docker/compose.dev.yml up -d

cp .env.example apps/web/.env.local     # adjust DATABASE_URL if needed
pnpm dev                                # http://localhost:3000, migrations run on start
```

On Windows, run the same commands in PowerShell or Git Bash. Use `copy .env.example apps\web\.env.local` in PowerShell.

### Tests

```bash
# TypeScript: unit tests for shared logic and the SDK, plus web integration
# tests against a real PostgreSQL database (wiped before each run).
createdb agentpulse_test   # once; or use the dev compose database
TEST_DATABASE_URL=postgres://agentpulse:agentpulse@localhost:5432/agentpulse_test pnpm test

pnpm typecheck
pnpm lint

# Python SDK
cd sdks/python
python -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]"
pytest && ruff check . && mypy agentpulse
```

### Database changes

1. Edit `packages/database/src/schema.ts`.
2. Generate a migration: `pnpm db:generate` (writes SQL to `packages/database/drizzle`).
3. Review the SQL. Migrations must be safe to apply to a live database: add columns as nullable or with defaults, and avoid long table locks.
4. Commit the schema change and the migration together.

## Coding standards

- TypeScript strict mode, no `any` without a reason in a comment.
- Validate every input at the boundary with zod, on the server even when the client validates too.
- Every database query that touches tenant data must be scoped by project. Use `apiProject` / `requireProjectPage` for authorization; never trust IDs from the client.
- Never log request bodies, payloads, tokens or headers.
- Handle loading, empty, error and success states in the UI. Buttons must do something real.
- No fake data outside the demo generator, and the demo must stay labelled as demo.
- Keep dependencies minimal and explain new ones in the pull request.
- Write tests for business logic: ingestion, cost, redaction, authorization, alerting.

Formatting: Prettier for TypeScript (`pnpm format`), Ruff for Python.

## Commits and pull requests

Use [Conventional Commits](https://www.conventionalcommits.org): `feat(sdk): add retries to python transport`, `fix(ingest): ...`, `docs: ...`. Scopes: `web`, `ingest`, `api`, `ui`, `db`, `sdk`, `sdk-py`, `alerts`, `docs`, `ci`.

Before opening a pull request:

- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
- [ ] Python SDK checks pass if you touched `sdks/python`.
- [ ] New behaviour has tests.
- [ ] Docs and `CHANGELOG.md` (Unreleased section) are updated.
- [ ] Migrations are included for schema changes.
- [ ] No secrets, real customer data or generated files are committed.

A maintainer reviews every pull request. Squash merging keeps the history readable.

## License of contributions

AgentPulse is licensed under Apache-2.0. Unless you state otherwise, any contribution you submit is licensed under the same terms (section 5 of the license). You keep the copyright to your contribution.
