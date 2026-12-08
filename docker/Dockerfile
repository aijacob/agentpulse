# syntax=docker/dockerfile:1.7
# AgentPulse production image: Next.js standalone server, non-root, no build tools.

ARG NODE_IMAGE=node:22.23.5-alpine3.25

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

# Install dependencies for the web app and its workspace packages only.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/database/package.json packages/database/
COPY packages/shared/package.json packages/shared/
# Behind a TLS-intercepting proxy, pass its CA as a build secret:
#   docker build --secret id=extra_ca,src=/path/to/ca.pem ...
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    pnpm install --frozen-lockfile --filter "@agentpulse/web..."

FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/database packages/database
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @agentpulse/web build

FROM ${NODE_IMAGE} AS runner
LABEL org.opencontainers.image.title="AgentPulse" \
      org.opencontainers.image.description="Open-source observability for AI agents and LLM applications" \
      org.opencontainers.image.source="https://github.com/aijacob/agentpulse" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.authors="Athul Iyju Jacob"
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    MIGRATIONS_DIR=/app/migrations \
    AGENTPULSE_DATA_DIR=/data
WORKDIR /app
RUN addgroup -S -g 1001 agentpulse && adduser -S -u 1001 -G agentpulse agentpulse \
    && mkdir -p /data && chown agentpulse:agentpulse /data
COPY --from=build --chown=agentpulse:agentpulse /repo/apps/web/.next/standalone ./
COPY --from=build --chown=agentpulse:agentpulse /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=agentpulse:agentpulse /repo/apps/web/public ./apps/web/public
COPY --from=build --chown=agentpulse:agentpulse /repo/packages/database/drizzle ./migrations
USER agentpulse
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "apps/web/server.js"]
