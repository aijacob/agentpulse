## What this changes

<!-- What and why. Link the issue: Closes #123 -->

## How it was tested

<!-- Commands you ran, screenshots for UI changes. -->

## Checklist

- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass
- [ ] Python SDK checks pass (if `sdks/python` changed)
- [ ] Tests cover the new behaviour
- [ ] Migrations included for schema changes, and safe for live databases
- [ ] Docs and `CHANGELOG.md` (Unreleased) updated
- [ ] Authorization: every new endpoint checks project access and role
- [ ] No secrets, payload contents or real customer data in code, tests, logs or screenshots
