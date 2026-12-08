# Deployment

AgentPulse is one Node.js service and a PostgreSQL database. The default `docker-compose.yml` runs both and is safe for a single machine: the dashboard listens on `127.0.0.1:3000` and PostgreSQL is not published at all.

> **Never expose the dashboard or the ingestion endpoint to the internet without TLS, a strong `AGENTPULSE_SECRET`, closed sign-up and network controls in front of it.** Traces contain prompts and responses.

## Checklist before going beyond localhost

1. **TLS.** Terminate HTTPS in a reverse proxy (Caddy, nginx, Traefik, a cloud load balancer). Do not serve AgentPulse over plain HTTP on a network.
2. **`APP_URL`.** Set it to the public URL, for example `https://agentpulse.example.com`. It is used for invite links, alert links, secure cookies and the CSRF origin check.
3. **`AGENTPULSE_SECRET`.** Set at least 32 random characters (`openssl rand -base64 48`) and back it up. It encrypts notification channel secrets; losing it makes saved channels unreadable. If you do not set it, one is generated in the data volume; back that volume up.
4. **Database credentials.** Change `POSTGRES_PASSWORD` from the default before the first start, and keep PostgreSQL on a private network. Use managed PostgreSQL with backups for important data.
5. **Sign-up.** Keep `AGENTPULSE_ALLOW_SIGNUP=first-user` (the default) so teammates join through invite links.
6. **Proxy headers.** Behind a reverse proxy you control, set `AGENTPULSE_TRUST_PROXY=true` so rate limits and the audit log see real client IPs. Never enable it when clients can reach AgentPulse directly.
7. **Ingestion access.** If only your own services send data, restrict `/api/v1/*` to your network in the proxy. If agents run elsewhere, keep keys scoped per project and set expiries.
8. **Retention.** Pick a retention period per project (Settings → Privacy and retention). Shorter is safer for sensitive data.
9. **Backups and upgrades.** Back up PostgreSQL. Migrations run automatically on start; take a backup before upgrading.

## Example: Caddy in front of Compose

```yaml
# docker-compose.override.yml
services:
  web:
    environment:
      APP_URL: https://agentpulse.example.com
      AGENTPULSE_SECRET: ${AGENTPULSE_SECRET}
      AGENTPULSE_TRUST_PROXY: "true"
    ports: !reset []
  caddy:
    image: caddy:2
    ports: ["80:80", "443:443"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
    networks: [public]
volumes:
  caddy_data:
```

```
# Caddyfile
agentpulse.example.com {
  reverse_proxy web:3000
}
```

Server-Sent Events (Live activity) need response buffering off; Caddy streams by default, and AgentPulse sends `X-Accel-Buffering: no` for nginx.

## Container hardening (already in the default Compose file)

- Runs as a non-root user (uid 1001).
- Read-only root filesystem with `tmpfs` for `/tmp` and the Next.js cache.
- All Linux capabilities dropped, `no-new-privileges`.
- PostgreSQL only on an internal network.
- Health check on `/api/health`.

## Running several replicas

Several web containers can share one database:

- the background worker takes a PostgreSQL advisory lock, so only one replica runs each cycle;
- live activity uses PostgreSQL `LISTEN/NOTIFY`, so every replica sees every event;
- the per-key ingestion rate limit is in memory, so the effective limit is multiplied by the number of replicas. Enforce a global limit in your proxy if you need one.

Set `AGENTPULSE_WORKER=false` on replicas that should only serve traffic.

## Building the image behind a proxy

If your network intercepts TLS, pass the proxy CA as a build secret:

```bash
docker build --secret id=extra_ca,src=/path/to/corporate-ca.pem -f docker/Dockerfile -t agentpulse:local .
```

## Without Docker

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm --filter @agentpulse/web build
cp -r apps/web/.next/static apps/web/.next/standalone/apps/web/.next/static
cp -r apps/web/public apps/web/.next/standalone/apps/web/public
cd apps/web/.next/standalone
DATABASE_URL=... MIGRATIONS_DIR=../../../../packages/database/drizzle AGENTPULSE_SECRET=... APP_URL=... node apps/web/server.js
```

Run it under a process manager (systemd, PM2) behind a TLS proxy.
