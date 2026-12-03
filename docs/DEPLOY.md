# Deploying BoDash

The official way to run the Portal is the container image
(`ghcr.io/radoslaw-sz/bodash`) with Postgres. The container is stateless: views,
dashboards, scans, tokens and encrypted credentials all live in the database.
(`pnpm dev` from a checkout keeps working for development, with files in
`.bodash/` and no auth.)

## Quick start

```bash
npx @bodash-app/cli init          # writes docker-compose.yml + .env (generated secrets), starts it,
                         # creates a first API token, prints the `claude mcp add …` command
```

By hand instead: `cp .env.example .env`, fill in the secrets (the commands are in the file),
`docker compose up -d` (app on 127.0.0.1:3000 + Postgres).

| Command | What it does |
|---|---|
| `bodash init [--dir D] [--port N] [--url URL] [--telemetry\|--no-telemetry] [--yes] [--dry-run]` | Install an instance. |
| `bodash upgrade [--to VERSION]` | Back up, set `BODASH_VERSION` (default: the CLI's own version), pull, restart, wait for health. Use `npx @bodash-app/cli@<version> upgrade` to pick a version. |
| `bodash backup` | `pg_dump` and a copy of `.env` as **two files** in `backups/`; store them apart. |
| `bodash restore <file.sql> --yes` | Replace the data with a dump (use the `.env` saved with it). |
| `bodash token …`, `bodash secrets rotate`, `bodash migrate` | Run in the container: `docker compose exec app bodash …`. |
| `bodash mcp` | The MCP server for Claude Code (`npx -y @bodash-app/cli@<version> mcp`). |

Open http://localhost:3000, sign in with `BODASH_ADMIN_PASSWORD`, create a token
under **Tokens** — the page prints the `claude mcp add …` command with it.

`docker-compose.yml` publishes the port on loopback only. Put a TLS reverse
proxy in front before you change that, and set `BODASH_URL` to the public URL.

## Configuration

| Variable | Meaning |
|---|---|
| `BODASH_DATABASE_URL` | Postgres (the compose file sets it). `BODASH_DATABASE_POOL_MAX` (default 5) per process. |
| `BODASH_DATABASE_URL_DIRECT` | A direct (non-pooled) URL used for `LISTEN`. Needed behind PgBouncer in transaction mode, which cannot LISTEN; defaults to the main URL. |
| `BODASH_ADMIN_PASSWORD`, `BODASH_AUTH_SECRET` | UI password; ≥ 32 characters to sign sessions. **Required**: a production build refuses to start without them. |
| `BODASH_AUTH=disabled` | The only way to run without auth, on purpose (a banner in the log). It does not depend on the address you expose. |
| `BODASH_ENCRYPTION_KEY` | 32 bytes, base64 or hex. Encrypts credentials in the database. Required with Postgres unless `BODASH_CONNECTIONS` is used. |
| `BODASH_ENCRYPTION_KEYS_OLD` | Comma-separated previous keys, read-only (rotation). |
| `BODASH_CONNECTIONS` | Credentials as JSON from the environment (read-only in the UI, never stored). |
| `BODASH_URL` | The URL people and tools reach the instance on. |
| `BODASH_SANDBOX_ORIGIN` | A separate origin for sandbox frames (recommended; see docs/views-acceptance.md). |
| `BODASH_HTTP_ALLOW_PRIVATE` | Comma-separated CIDRs (`10.20.0.0/16,192.168.1.5`) a connector may reach inside your network. Empty = none (see Outbound requests). |
| `BODASH_EXTENSIONS_DIR` | Build time: a directory with `bodash.ext.json`, `connectors/`, `blocks/` to build into the image (your own connectors and blocks). |
| `BODASH_VERSION` | The image tag in compose (`bodash upgrade` edits it); inside the image, its release version. |
| `BODASH_TELEMETRY` | `1` turns on the anonymous daily usage ping; off otherwise ([TELEMETRY.md](TELEMETRY.md)). |

## Security model

- **UI:** one admin password, a signed session cookie (7 days). Failed logins
  are limited (5 per 15 minutes per client, then locked, longer on repeats; shared
  between replicas through the database). Behind a reverse proxy, set
  `X-Forwarded-For` so clients are told apart.
- **CLI and MCP:** API tokens (`bdsh_…`), created in the UI or with
  `bodash token create`. Only a hash is stored; each token has scopes
  (`read`, `views:write`, `data:read`, `scan:write`, `admin`), shows when it was
  last used and can be revoked at once on every instance. Use one per machine.
  A token ends up in plain text in that machine's `~/.claude.json` — keep the
  scopes narrow.
- **Credentials:** AES-256-GCM in the database, bound to the record's
  immutable `uid`. This protects a leaked dump or backup and anyone with
  read-only access to the database. It does **not** protect against someone who
  has both the instance's environment and the database.
- **`/api/health`** without a session or token returns only `ok` / `unhealthy`;
  details need a sign-in.

## Outbound requests (SSRF)

The Portal runs in your cloud, often with an IAM role, and connectors call URLs that come from data.
Every connector request goes through one guard (`ctx.http`, `packages/core/src/server/safe-fetch.ts`):

- the address is checked **when the socket connects**, against what the name resolves to at that moment, so
  DNS rebinding does not work; IP literals are checked before connecting; every redirect hop is checked again
  and credentials headers are dropped when a redirect leaves the origin;
- **never reachable**, whatever you configure: link-local (`169.254.0.0/16`: EC2, ECS and GCP metadata, and
  `fe80::/10`), multicast, `0.0.0.0/8`, and the metadata addresses of Azure, Alibaba, Oracle and AWS IPv6;
- loopback and private ranges (10/8, 172.16/12, 192.168/16, 100.64/10, `fc00::/7`, …) are refused until you list
  the ranges you need in `BODASH_HTTP_ALLOW_PRIVATE` (e.g. an internal Jira). A malformed list fails loudly.

Proxy variables (`HTTP_PROXY`, `HTTPS_PROXY`, `NODE_USE_ENV_PROXY`) are **ignored** for connector requests:
through a proxy the guard would check the proxy's address instead of the target's. The instance needs direct
egress to the APIs it reads (GitHub, Vercel, …). An egress proxy that checks targets itself is not supported yet.

A connector that calls the global `fetch` bypasses this: `describeConnectorSources` (a test every connector carries) fails on it.

## Extensions

Your own connectors and catalog blocks are code you review in git, built into your image
(`BODASH_EXTENSIONS_DIR`, `apps/portal/scripts/gen-extensions.mjs`), under your namespace
(`acme.jira`, never a name BoDash uses). They are written against `@bodash/sdk`, whose version a
`bodash.ext.json` (`{ "sdk": "^1", "namespace": "acme" }`) states. An extension that does not fit
(another SDK major, a badly named id, a collision) is **switched off with a reason** (Setup and
`/api/health`), the instance keeps running, and the views that use it show "Widget needs updating" until it is
back; saving other widgets of such a view still works. Renaming a connector keeps your data: `renamedFrom` in its
manifest moves views, connections and each repository's account pick to the new id.

Layout, in a bodash checkout at your instance's version (`extensions/*` is a pnpm workspace, so `@bodash/sdk`
resolves without publishing anything):

```
extensions/acme/
  package.json          bodash-extension-acme, depends on "@bodash/sdk": "workspace:*"
  tsconfig.json         extends @bodash/typescript-config/library.json
  bodash.ext.json       { "sdk": "^1", "namespace": "acme" }
  connectors/jira.ts    export default defineConnector({ manifest: { id: "acme.jira", … } })
  connectors/jira/      its other modules and tests (every .ts directly in connectors/ is a connector)
  blocks/*.block.tsx    export default defineBlock(…)
```

Your AI agent writes a connector with `get_prompt('build-connector', { id: 'acme.jira' })` (or Integrations ›
Browse › "Missing an integration?" with a namespace). Check and run it:

```bash
pnpm install
pnpm --filter bodash-extension-acme test
BODASH_EXTENSIONS_DIR=extensions/acme pnpm --filter @bodash/portal test   # templates fit the catalog
BODASH_EXTENSIONS_DIR=extensions/acme pnpm dev:app
```

Build your image and point the instance at it (`.env`):

```bash
docker build --build-arg BODASH_EXTENSIONS_DIR=extensions/acme --build-arg BODASH_VERSION=0.2.0 \
  -t ghcr.io/acme/bodash:0.2.0-acme .
# .env: BODASH_IMAGE_ORG=acme  BODASH_VERSION=0.2.0-acme   → docker compose up -d
```

To upgrade: check out the new version, run the checks, rebuild with the new tag, then
`npx @bodash-app/cli upgrade --to 0.3.0-acme` (backup, switch, restart; an image that exists only on this machine is not
pulled). With `BODASH_IMAGE_ORG` set to your organization, `bodash upgrade` without `--to` stops and says this
instead of moving the instance to the official image, which would drop your extension.

## Several replicas

Safe: migrations run under a Postgres advisory lock; credentials and tokens are in
the database; after a write to a connection every replica clears its caches
(`LISTEN`/`NOTIFY`) and clears them completely after a lost listener
connection. Use `/api/health` for readiness: 503 means a failed migration or a
key that does not match the stored data.

## Backup

Back up **two things, separately**: `pg_dump` of the database and the `.env`
(the encryption key). The dump without the key cannot be read; the key together
with the dump is everything an attacker needs.

## Upgrades and rollback

`npx @bodash-app/cli@<new version> upgrade` does all of it, including the backup. By hand:

1. Back up (above).
2. Set `BODASH_VERSION` to the new tag, `docker compose pull && docker compose up -d`.
3. Migrations run at start-up (or `docker compose exec app bodash migrate`).

A client of another API version fails with a clear message instead of odd errors:
`bodash mcp` and the plugin compare `/api/version` at start-up. The plugin pins its client
(`npx @bodash-app/cli@<version> mcp`), so keep it on the instance's version.

Migrations only add (expand/contract), so the previous image keeps reading the
data after a rollback; `/api/health` (signed in) then notes that the database is
newer than the image. A full rollback of the data means restoring the backup.

## Rotating the encryption key

`bodash secrets rotate` only re-encrypts; the new key has to be in the
environment first.

1. `openssl rand -base64 32` → the new key.
2. In `.env`: `BODASH_ENCRYPTION_KEY=<new>`, `BODASH_ENCRYPTION_KEYS_OLD=<old>`.
3. Restart every replica (new writes use the new key; old records still read).
4. `docker compose exec app bodash secrets rotate`.
5. Check `recordsPerKey` in `/api/health` (signed in): only the new key remains.
6. Remove `BODASH_ENCRYPTION_KEYS_OLD`, restart.
7. Back up the new `.env`.

## From a checkout (`.bodash/`)

`BODASH_DATABASE_URL=… BODASH_ENCRYPTION_KEY=… pnpm bodash store import` copies
views, dashboards, scans, sandbox blocks and, with a key, the connections
(encrypted). Alternatively mount the old `config.json` at
`$BODASH_DATA_DIR/config.json`: on first start it is imported into the
encrypted table and renamed `config.json.migrated`.

## Reverse proxy

Terminate TLS there, forward `X-Forwarded-For` and `X-Forwarded-Proto` (the
session cookie gets `Secure` on https). If a future endpoint streams (SSE), disable
response buffering for it (nginx: `X-Accel-Buffering: no`); today scan
progress is polled.
