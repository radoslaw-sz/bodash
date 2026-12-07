# syntax=docker/dockerfile:1
#
# BoDash: the one official way to run the Portal (docs/DEPLOY.md).
# Build on the architecture you run (esbuild's native binary is resolved per
# platform at install time): `docker build -t bodash .`, or the release
# workflow, which builds amd64 and arm64 on native runners.

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

# Dependencies first: this layer is reused until the lockfile changes.
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm fetch

FROM deps AS build
# Your own connectors and blocks (docs/DEPLOY.md › Extensions): --build-arg BODASH_EXTENSIONS_DIR=extensions/acme
ARG BODASH_EXTENSIONS_DIR=
ENV BODASH_EXTENSIONS_DIR=${BODASH_EXTENSIONS_DIR}
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --offline
RUN pnpm --filter "@bodash/portal..." build && pnpm --filter @bodash-app/cli bundle

FROM node:${NODE_VERSION}-slim AS runtime
ARG BODASH_VERSION=dev
# The SDK this image provides (packages/sdk/package.json; the release and CI pass it): `bodash upgrade`
# in a BoDash project reads it to tell whether the project's extension runs on this image.
ARG SDK_VERSION=
LABEL org.bodash.sdk=${SDK_VERSION}
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 BODASH_VERSION=${BODASH_VERSION}
RUN groupadd --system --gid 1001 bodash && useradd --system --uid 1001 --gid bodash --home /app bodash
WORKDIR /app
COPY --from=build --chown=bodash:bodash /repo/apps/portal/.next/standalone ./
COPY --from=build --chown=bodash:bodash /repo/apps/portal/.next/static ./apps/portal/.next/static
# The CLI in the image: `docker compose exec app bodash migrate | token | secrets rotate`.
COPY --from=build /repo/apps/cli/dist/bodash.mjs /app/bin/bodash.mjs
RUN printf '#!/bin/sh\nexec node /app/bin/bodash.mjs "$@"\n' > /usr/local/bin/bodash && chmod +x /usr/local/bin/bodash
USER bodash
EXPOSE 3000
# Unhealthy (503) on a failed migration or a key that does not match the data.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/portal/server.js"]
