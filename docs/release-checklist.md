# Release checklist

Releases follow [Semantic Versioning](https://semver.org). Until 1.0, breaking changes bump the minor version and are listed under **Changed** in the changelog.

## Before tagging

- [ ] `main` is green in CI (lint, typecheck, tests, Python SDK, Docker build, security checks).
- [ ] `CHANGELOG.md`: move items from **Unreleased** into a new version section with the date.
- [ ] Bump versions consistently:
  - `apps/web/package.json`, `packages/*/package.json`
  - `packages/sdk-typescript/src/version.ts`
  - `sdks/python/pyproject.toml`, `sdks/python/agentpulse/_version.py`
  - `CITATION.cff` (`version`, and add `date-released`)
- [ ] `ROADMAP.md` statuses match what ships.
- [ ] New migrations are reviewed and apply cleanly to a copy of the previous version's database.
- [ ] `docker compose up -d` on a clean machine: sign up, create a key, run `examples/basic-agent` and `examples/python-agent`, see traces, costs, errors and live activity.
- [ ] README instructions still work as written.
- [ ] No secrets in the diff (`gitleaks detect` or GitHub secret scanning).
- [ ] `SECURITY.md` contact is real, not the placeholder.

## Tagging

```bash
git tag -s v0.1.0 -m "AgentPulse v0.1.0"
git push origin v0.1.0
```

The release workflow builds and tests everything again, builds the Docker image, generates an SBOM, and creates a draft GitHub release. Nothing is published until tests pass.

## After the workflow

- [ ] Review the draft release notes and attach highlights from the changelog.
- [ ] Publish the release.
- [ ] Publish SDKs (manual until automated):
  - `pnpm --filter @agentpulse/sdk build && cd packages/sdk-typescript && npm publish --access public --provenance`
  - `cd sdks/python && python -m build && twine upload dist/*`
  - Before the first PyPI upload: the name `agentpulse` on PyPI is taken by an unrelated project, so this upload is rejected. Pick a free distribution name in `sdks/python/pyproject.toml` (the import name `agentpulse` can stay), then update the install lines in the README, `sdks/python/README.md`, `docs/integrations/langchain.md` and `apps/web/src/lib/snippets.ts`.
  - Before the first npm publish: make sure you own the `@agentpulse` scope on npm (create the organization if it is free).
- [ ] Announce in Discussions.
