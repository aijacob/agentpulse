# Security policy

AgentPulse is an open-source project created and maintained by Athul Iyju Jacob. It stores AI prompts, responses and tool payloads, so security reports are taken seriously and handled before anything else.

## Supported versions

AgentPulse is pre-1.0. Security fixes are made on the latest minor release only.

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |
| < 0.1 | No |

## Reporting a vulnerability

**Do not open a public issue, pull request or discussion for a vulnerability.**

Report privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability** (GitHub private vulnerability reporting). If that option is unavailable, contact the maintainer through the contact details on [athuliyjujacob.com](https://www.athuliyjujacob.com) and ask for a private channel; do not include vulnerability details in that first message.

Please include:

- the affected version or commit;
- the component (dashboard, REST API, ingestion, OTLP endpoint, worker, TypeScript SDK, Python SDK, Docker setup);
- steps to reproduce, or a proof of concept;
- the impact you expect (data exposure, privilege escalation, denial of service, ...).

## What to expect

| Step | Target |
| --- | --- |
| Acknowledgement | within 3 business days |
| Initial assessment and severity | within 7 days |
| Fix or mitigation for high and critical issues | as fast as possible, normally within 30 days |
| Public advisory | after a fix is released, coordinated with you |

You will be kept informed during the process and credited in the advisory unless you prefer to stay anonymous. Please give the project reasonable time to fix an issue before disclosing it publicly.

## Security updates

Fixes are published as patch releases with a GitHub Security Advisory and an entry in [CHANGELOG.md](CHANGELOG.md). Watch the repository's releases to be notified.

## Scope

In scope: code in this repository and the default Docker deployment.

Out of scope: deployments that ignore [docs/deployment.md](docs/deployment.md) (for example a dashboard exposed to the internet without TLS), vulnerabilities in third-party dependencies that do not affect AgentPulse, social engineering, and denial of service that needs more traffic than the documented rate limits allow.

## Hardening guidance

Read [docs/deployment.md](docs/deployment.md) and the [threat model](docs/security/threat-model.md). In short: run behind TLS, set `APP_URL` and `AGENTPULSE_SECRET`, keep PostgreSQL on a private network, keep sign-up closed, use short retention for sensitive projects, and rotate API keys.
