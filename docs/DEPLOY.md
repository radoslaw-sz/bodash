# Deploying BoDash

The official way to run the Portal is the container image
(`ghcr.io/radoslaw-sz/bodash`) with Postgres. The container is stateless: views,
dashboards, scans, tokens and encrypted credentials all live in the database.
(`pnpm dev` from a checkout keeps working for development, with files in
`.bodash/` and no auth.)

## Quick start

```bash
mkdir bodash && cd bodash
npx @bodash-app/cli new           # a BoDash project here (or ~/bodash): docker-compose.yml + .env (generated
                                  # secrets), started on the first free port from 3000; a first API token,
                                  # this computer signed in, Claude Code connected, a sign-in link
```

By hand instead: `cp .env.example .env`, fill in the secrets (the commands are in the file),
`docker compose up -d` (app on 127.0.0.1:3000 + Postgres).

| Command | What it does |
|---|---|
| `bodash new [namespace] [--namespace NS] [--dir D] [--port N] [--url URL] [--telemetry\|--no-telemetry] [--no-mcp] [--no-scan] [--yes] [--dry-run]` | Make a BoDash project and start it: asks where (this directory when it is empty and outside any git repository, else `~/bodash`) and the namespace of your own connectors (a random two-word default), writes the files and `.env`, installs `@bodash-app/sdk`, signs this computer's CLI in (the login keeps the project's dir), then — asked first — connects Claude Code and scans the repository it was run in. |
| `bodash open` | Open the instance signed in: a one-time link (10 minutes) signed with `BODASH_AUTH_SECRET`. |
| `bodash login [url] [--token-stdin] [--no-default]`, `bodash logout [url]` | This computer's CLI gets an API token through the browser (or pasted); kept in `~/.config/bodash/config.json`. |
| `bodash upgrade [--to VERSION] [--force]` | Check that the target image runs the project's connectors, back up, set `BODASH_VERSION` (default: the CLI's own version), restart, deploy. Use `npx @bodash-app/cli@<version> upgrade` to pick a version. |
| `bodash backup` | `pg_dump` and a copy of `.env` as **two files** in `backups/`; store them apart. |
| `bodash restore <file.sql> [--yes]` | Replace the data with a dump (use the `.env` saved with it); asks first on a terminal. |
| `bodash token …`, `bodash secrets rotate`, `bodash migrate` | Run in the container: `docker compose exec app bodash …`. |
| `bodash mcp` | The MCP server for Claude Code (`npx -y @bodash-app/cli@<version> mcp`). |

`new` opens BoDash signed in; later `bodash open` (or sign in with `BODASH_ADMIN_PASSWORD`).
Other computers: `npx @bodash-app/cli login <url>`; tokens by hand under **API tokens**.
The project commands (`open`, `dev`, `deploy`, `blocks pull`, `upgrade`, `backup`, `restore`) work on `--dir`,
else the current directory, else the project `new` made on this computer (saved with its login); they print
which project first.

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
| `BODASH_EXTENSIONS_PATH` | Run time: the directory with a BoDash project's bundle (`bodash.ext.json` + `extension.cjs`, written by `bodash deploy`), loaded at start-up. Default `/app/extensions` when it holds one (a project's compose mounts it there). |
| `BODASH_EXTENSIONS_DIR` | Build time, from a checkout: a directory with `bodash.ext.json`, `connectors/`, `blocks/` to build into the image (your own catalog blocks need this). |
| `BODASH_VERSION` | The image tag in compose (`bodash upgrade` edits it); inside the image, its release version. |
| `BODASH_TELEMETRY` | `1` turns on the anonymous daily usage ping; off otherwise. `bodash new` writes it from the answer (default yes on a terminal, off without one or with `DO_NOT_TRACK=1`; [TELEMETRY.md](TELEMETRY.md)). |
| `BODASH_GITHUB_APP_ID`, `_CLIENT_ID`, `_CLIENT_SECRET`, `_PRIVATE_KEY` (or `_PRIVATE_KEY_FILE`) | A GitHub App for sign-in, instead of creating one in Settings (optional; see *Sign in with GitHub*). |
| `BODASH_GITHUB_URL`, `BODASH_GITHUB_ORGS` | With the above: a GitHub Enterprise Server address, and the organisations (comma separated) it is installed in. |
| `BODASH_BREAK_GLASS` | What the instance password may do once accounts exist: `form` (default), `cli-only` (only `bodash open`) or `off` (nothing; needs an active owner). |
| `BODASH_NAMESPACE` | The project's namespace (`bodash new` writes it): BoDash offers `build-connector <namespace>.<id>` for each connector a scan proposes. |

## Users and roles

Design and rules: [USERS.md](USERS.md). In short:

- **Roles** are cumulative: `viewer` reads (views, dashboard, data); `editor` also changes views, the dashboard, sandbox
  blocks and scans; `admin` also manages people, connections (credentials) and every token; `owner` can also give the
  `owner` role. Nobody can give a role above their own, or change someone who ranks equal or above them.
- **Accounts need Postgres.** Under **Users** an admin creates an invitation (a role, optionally the person's email, valid
  7 days, used once) and hands the link over; no mail server is needed. The person sets a name and a password. A
  password reset is the same kind of link and ends that person's sessions.
- **The instance password** (`BODASH_ADMIN_PASSWORD`) keeps working as a way back in: it signs in as *owner* ("break-glass";
  its changes are recorded as the instance owner). `bodash new` and `bodash open` need no change. Create your own
  account, then tighten it with `BODASH_BREAK_GLASS`: `form` (default: the login form and `bodash open`),
  `cli-only` (only the one-time link of `bodash open`) or `off` (it signs in nowhere, its old tokens stop; BoDash then
  refuses to start without an active owner). Changing `BODASH_ADMIN_PASSWORD` signs out everyone who signed in with it or
  with a `bodash open` link. If it leaked, follow *If the instance password leaked* below.
- **Your account** (your name in the sidebar): change your name and password, or sign out every other browser. API
  tokens keep working through both; revoke them under *API tokens*.
- **Locked out?** On the instance: `docker compose exec app bodash user invite --role owner` prints a link;
  `bodash user reset-link <email>` and `bodash user set-role <email> <role>` also work directly on the database.
- **Audit:** role, account, connection, view, sandbox block and scan changes are written to `audit_events` (who, what,
  when; never secret values) and kept 90 days. There is no screen for it yet.
- **Without Postgres** (development, `BODASH_AUTH=disabled`, the demo) there are no accounts and nothing changes.
- **Going back to 0.4.0 is not supported.** An older version ignores roles, disabled accounts and token expiry. If you
  must, first revoke the tokens of everyone who should not have full access.

### Sign in with GitHub

Needs accounts (Postgres), `BODASH_ENCRYPTION_KEY`, and `BODASH_URL` set to the address people use: GitHub sends them
back there.

1. **Single sign-on** (the menu at the bottom of the sidebar; admins): type your organisation (and the address of your Enterprise Server, if any), then
   **Create GitHub App**. GitHub shows the app it is about to create; confirm, then **install** it in the organisation.
   You need to be an owner of the organisation.
2. Choose **who gets in**: invited people only (GitHub replaces their password), or every member of the organisation.
   Optionally map teams to roles. **Preview access** shows what a login would get, without signing them in.
3. People use **Sign in with GitHub** on the login page, or **Join with GitHub** on an invitation. An existing admin or
   owner links it under their account.

- **As code** (Kubernetes): create the app on GitHub yourself — callback `<BODASH_URL>/auth/github/callback`, setup URL
  `<BODASH_URL>/settings/sign-in/github/installed`, permissions *Members: read* and *Email addresses: read*, webhook
  off — and set the `BODASH_GITHUB_*` variables. Settings then only changes the rules.
- **Enterprise Server on a private network:** list its range in `BODASH_HTTP_ALLOW_PRIVATE`. If it refuses PKCE, turn
  it off in the rules.
- **GitHub shows 404 instead of coming back:** the app is private to its organisation, so someone outside it is
  stopped by GitHub and never reaches BoDash. Add them to the organisation first; they must accept the invitation.
- **The address changed:** change the callback URL in the app's settings on GitHub (Single sign-on warns).
- **Someone left the organisation:** they lose access at their next sign-in or within six hours (**Check now**
  does it at once). If GitHub cannot be asked, nothing changes.
- **GitHub or the app broke sign-in:** use the instance password, or
  `docker compose exec app bodash sign-in disable github`.

### If the instance password leaked

Someone who had it was an owner: they may have invited themselves, made reset links or created tokens. In this order:

1. Change `BODASH_ADMIN_PASSWORD` **and** `BODASH_AUTH_SECRET`, then restart. The new secret ends every session (of
   accounts and of the instance password) and every unused `bodash open` link. It does **not** end waiting invitations,
   reset links or API tokens: the database holds only their hashes.
2. Under **Users**, disable the accounts you do not know (accounts are disabled, not deleted) and revoke waiting
   invitations and reset links. Check **Single sign-on** too: the app, the organisations and the team roles.
3. Under **API tokens**, revoke the ones you do not know, including those listed as *instance password*. A project's own
   token is one of these: make a new one and put it in the project's `.env` as `BODASH_TOKEN`.
4. See what was done, and undo it (roles, reset passwords, connections, views). With the bundled database:
   `docker compose exec db psql -U bodash -d bodash`

   ```sql
   -- by the instance password: its sessions and the tokens without an owner
   select at, action, target, data from audit_events
   where actor_id = '00000000-0000-4000-8000-000000000001' and at > '<time of the leak>' order by at;

   -- by accounts created since then (the usual move: invite yourself as owner, act from that account)
   select e.at, u.email, e.action, e.target from audit_events e
   join users u on u.id = e.actor_id
   where u.created_at > '<time of the leak>' order by e.at;
   ```
5. Once you have an owner account of your own, set `BODASH_BREAK_GLASS=cli-only` (or `off`).

## Security model

- **UI:** accounts (Postgres) with a role each, or the instance password; a signed session cookie (7 days).
  Failed logins are limited (5 per 15 minutes per client and, with an email, per client and address, then locked,
  longer on repeats; shared between replicas through the database). Behind a reverse proxy, set
  `X-Forwarded-For` so clients are told apart. See *Users and roles* below.
- **CLI and MCP:** API tokens (`bdsh_…`), created in the UI or with
  `bodash token create`. Only a hash is stored; each token has scopes
  (`read`, `views:write`, `data:read`, `scan:write`, `admin`), belongs to a person and never does more than that
  person's role allows (change the role and the token follows), shows when it was
  last used and can be revoked at once on every instance. Unused for 90 days it stops working (a token can be made
  to never expire, deliberately). Use one per machine.
  `bodash login <url>` gets one through the browser: the CLI listens on
  127.0.0.1, BoDash's `/cli/authorize` page (admin session, never framed, a POST
  only from its own origin) creates the token on a click and POSTs it to that
  loopback address only. The CLI keeps it in `~/.config/bodash/config.json`
  (mode 600) — not in `~/.claude.json`: `claude mcp add` holds only the URL.
  It is still plain text on that machine; keep the scopes narrow.
- **Credentials:** AES-256-GCM in the database, bound to the record's
  immutable `uid`. This protects a leaked dump or backup and anyone with
  read-only access to the database. It does **not** protect against someone who
  has both the instance's environment and the database.
- **Connection addresses:** changing where a connection's requests go (a field
  marked `kind: "url"`, such as GitLab's or Sentry's host) requires entering its
  secrets again, so a BoDash admin cannot send a stored token to another server.
- **Secrets managed outside BoDash** (Vault, Kubernetes, CI) go into
  `BODASH_CONNECTIONS`: the whole entry (connector, host, token) lives on the
  host and is read-only in BoDash. BoDash's forms take no reference to an
  environment variable: it would let a BoDash admin read the process's
  environment (the encryption key included) through a connector.
- **`/api/health`** without a session or token returns only `ok` / `unhealthy`;
  details need a sign-in.
- **Extensions** are trusted code in the Portal's process, next to the encryption key: an extension built
  into the image, and a BoDash project's bundle loaded from `BODASH_EXTENSIONS_PATH` alike. Whoever can write
  to that directory **on the host** (`.bodash/ext` of the project) runs code in the instance — the read-only
  mount only stops the container from changing it. Keep the directory writable by the deploying user only.
- **`bodash dev`** runs a second instance with `BODASH_AUTH=disabled` on `127.0.0.1` only (its own data, no
  database). Never publish its port or copy its settings to the instance people use.
- **The MCP server** is registered for the user (`claude mcp add -s user`, no token in it): `bodash mcp` reads
  the token from the CLI's config (`~/.config/bodash/config.json`, mode 600), or, started in a project, from its
  `.env`; never from a file in git.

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

Your own connectors and catalog blocks, under your namespace (`acme.jira`, never a name BoDash uses),
written against `@bodash-app/sdk` — the versioned contract; whatever else is in BoDash may change. A
`bodash.ext.json` (`{ "namespace": "acme", "sdk": "^1" }`) names the namespace and the SDK range. An extension
that does not fit (another SDK major, a badly named id, a collision, a view template that does not fit the
catalog) is **switched off with a reason** (Setup and `/api/health`), the instance keeps running, and the views
that use it show "Widget needs updating" until it is back; saving other widgets of such a view still works.
Renaming a connector keeps your data: `renamedFrom` in its manifest moves views, connections and each
repository's account pick to the new id.

There are two ways to run one.

### A BoDash project (connectors, no build)

```bash
npx @bodash-app/cli new          # the project + its instance (official image, Postgres); namespace e.g. acme
cd bodash                         # or wherever it was made
npx bodash deploy                 # tests → bundle → restart → is the extension active?
npx bodash dev                    # optional scratch instance on 127.0.0.1:3100 (own empty data), reloads connectors/ on every change
```

```
bodash/
  bodash.ext.json        { "namespace": "acme", "sdk": "^1" }
  package.json           "@bodash-app/sdk" (npm), "@bodash-app/cli" (= the BoDash version)
  connectors/jira.ts     export default defineConnector({ manifest: { id: "acme.jira", … } })
  connectors/jira/       its other modules and tests (every .ts directly in connectors/ is a connector)
  sandbox-blocks/<id>/   block.tsx + block.json (bodash blocks pull / deploy)
  docker-compose.yml     app (official image, ./.bodash/ext → /app/extensions:ro), db, dev (profile)
  .env                   secrets, the token, BODASH_NAMESPACE, optional BODASH_DEV_CONNECTIONS (dev); not in git.
```

`bodash deploy` builds `.bodash/ext/` with `@bodash-app/sdk/build` (`buildExtension`):

- the sources are scanned (network only through `ctx.http`, BoDash only through `@bodash-app/sdk`);
- esbuild bundles every connector with everything it imports except Node's own modules, and the build **stops**
  when anything — a dependency too — imports `http`, `https`, `net`, `tls`, `dgram` or `http2`, or the bundle
  uses the global `fetch`, `XMLHttpRequest` or `WebSocket`;
- the bundle is loaded once to check it exports connectors of the namespace, then swapped in (a failed build
  leaves the deployed one in place); `bodash.ext.json` gets `"builtWith"`: the SDK version inside the bundle.

At start-up the instance loads it (`apps/portal/lib/extensions-runtime.ts`). On top of the checks above it
switches the extension off when the bundle was built with a **newer SDK** than the image has, or another major
(`builtWith`); when it has catalog blocks (they need a build); when a manifest is not plain data; and when a
view template does not fit the catalog. The bundle has its own copy of the SDK and zod: a manifest is data, read
with the Portal's own schemas.

Sandbox blocks in git: `bodash blocks pull` writes the newest version of each block from the instance;
`bodash deploy` (and `bodash dev`, to its own instance) saves a block whose content differs from its newest
version as a new version, and leaves unchanged ones alone. Versions are numbered by each instance, so dev and
production differ; the views that pin a version stay in the instance's database (back it up).

**Upgrades.** The project pins `@bodash-app/cli`, so its version is the BoDash version. Install a newer one,
then `npx bodash upgrade`: it pulls the image and reads the SDK it provides (label `org.bodash.sdk`). It stops when
the project's `sdk` range does not accept it, when the installed `@bodash-app/sdk` is newer, or when the image has
no label (released before runtime extensions — e.g. a rollback with `--to`). `--force` goes on anyway (the
extension is then switched off until it fits). Otherwise: backup, `BODASH_VERSION`, restart, deploy.

**Another host.** `bodash deploy --image ghcr.io/acme/bodash:0.3.0-acme` builds the official image of the
project's `BODASH_VERSION` plus the bundle (`COPY` into `/app/extensions`, no Next.js build). Push it, and on that
host set `BODASH_IMAGE_ORG` / `BODASH_VERSION` to it. After a `bodash upgrade` run it again.

### A bodash checkout (catalog blocks too)

Catalog blocks are server components inside the Portal's build, so your own are built into an image
(`BODASH_EXTENSIONS_DIR`, `apps/portal/scripts/gen-extensions.mjs`). In a checkout at your instance's version
(`extensions/*` is a pnpm workspace, so `@bodash-app/sdk` resolves without publishing anything):

```
extensions/acme/
  package.json          bodash-extension-acme, depends on "@bodash-app/sdk": "workspace:*"
  tsconfig.json         extends @bodash/typescript-config/library.json
  bodash.ext.json       { "sdk": "^1", "namespace": "acme" }
  connectors/jira.ts    export default defineConnector({ manifest: { id: "acme.jira", … } })
  blocks/*.block.tsx    export default defineBlock(…) — may promote a sandbox block (promotedFrom)
```

```bash
pnpm install
pnpm --filter bodash-extension-acme test
BODASH_EXTENSIONS_DIR=extensions/acme pnpm --filter @bodash/portal test   # templates fit the catalog
BODASH_EXTENSIONS_DIR=extensions/acme pnpm dev:app
```

Build your image and point the instance at it (`.env`):

```bash
docker build --build-arg BODASH_EXTENSIONS_DIR=extensions/acme --build-arg BODASH_VERSION=0.2.0 \
  --build-arg SDK_VERSION=$(node -p 'require("./packages/sdk/package.json").version') \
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
