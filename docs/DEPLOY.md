# Deploying BoDash

The official way to run the Portal is the container image
(`ghcr.io/<org>/bodash`) with Postgres. The container is stateless: views,
dashboards, scans, tokens and encrypted credentials all live in the database.
(`pnpm dev` from a checkout keeps working for development, with files in
`.bodash/` and no auth.)

## Quick start

```bash
npx bodash init          # writes docker-compose.yml + .env (generated secrets), starts it,
                         # creates a first API token, prints the `claude mcp add …` command
```

By hand instead: `cp .env.example .env`, fill in the secrets (the commands are in the file),
`docker compose up -d` (app on 127.0.0.1:3000 + Postgres).

| Command | What it does |
|---|---|
| `bodash init [--dir D] [--port N] [--url URL] [--telemetry\|--no-telemetry] [--yes] [--dry-run]` | Install an instance. |
| `bodash upgrade [--to VERSION]` | Back up, set `BODASH_VERSION` (default: the CLI's own version), pull, restart, wait for health. Use `npx bodash@<version> upgrade` to pick a version. |
| `bodash backup` | `pg_dump` and a copy of `.env` as **two files** in `backups/`; store them apart. |
| `bodash restore <file.sql> --yes` | Replace the data with a dump (use the `.env` saved with it). |
| `bodash token …`, `bodash secrets rotate`, `bodash migrate` | Run in the container: `docker compose exec app bodash …`. |
| `bodash mcp` | The MCP server for Claude Code (`npx -y bodash@<version> mcp`). |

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

`npx bodash@<new version> upgrade` does all of it, including the backup. By hand:

1. Back up (above).
2. Set `BODASH_VERSION` to the new tag, `docker compose pull && docker compose up -d`.
3. Migrations run at start-up (or `docker compose exec app bodash migrate`).

A client of another API version fails with a clear message instead of odd errors:
`bodash mcp` and the plugin compare `/api/version` at start-up. The plugin pins its client
(`npx bodash@<version> mcp`), so keep it on the instance's version.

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
