# Store: where the Portal keeps its data

Status: stage 4b (2026-12-01). All data is behind one interface (`PortalStore`), with three implementations and a shared contract test.

## Interface

`PortalStore` is defined in `packages/core/src/store.ts` and exported from `@bodash/core`. It has one part per area:

| Part | Operations | Notes |
|---|---|---|
| `views` | `list`, `get`, `create`, `save`, `delete` | `create` returns `undefined` when the id is taken. `save` upserts one view. Both run `migrateViewInput` on save, and every read migrates again. |
| `dashboard` | `get`, `save`, `update(fn)` | `get` is `null` until the layout is saved once; until then every view gets its main card. `update` is an atomic read-modify-write. |
| `scans` | `list` (newest first), `get`, `save`, `delete` | `save` validates against `ScanResultSchema`. |
| `progress` | `get`, `list`, `append`, `finish`, `delete` | `append` is atomic per repository. The run rules (`nextProgress`, `finishedProgress`) are shared pure functions. |
| `state` | `get`, `setRepoConnection`, `setOnboardingSkipped`, `setDismissed`, `forgetConnection` | Each operation changes one fact, so there is no read-modify-write of the whole state. |
| `connections` | `list`, `get`, `save`, `delete`, `configuredConnectorIds`, `readOnly?` | Credentials. Never in plain text in the database (see below). |
| `sandboxBlocks` | `SandboxBlockStore` (`packages/core/src/sandbox.ts`) | Versions are append-only. A number is never reused, also after `removeVersion` or `remove`. |

Rules the rest of the Portal relies on:

- **The store is picked in one place:** `apps/portal/lib/store.ts`. Nothing else imports an implementation. The exception is `findWorkspaceRoot` in `how-to-scan.tsx`, which is not data.
- **Operations across areas happen in the gateway.** `removeView` deletes the view, then takes its cards off the dashboard through `dashboard.update`. `removeConnection` deletes the connection, then calls `state.forgetConnection`.
- **A refused write throws `StoreReadOnlyError` (403).** This covers the public demo (`DemoReadOnlyError`) and connections managed by env. UI forms show `connections.readOnly` instead of inputs.
- **In-process caches are optimizations only.** The SWR source cache, compiled props schemas and the bundles in the browser are never a source of truth. `refreshView` clears the cache of the instance that handles it; other instances refresh after the TTL.

## Implementations

| Store | Where | Picked when |
|---|---|---|
| Files: `createFileStore(dir)` | `@bodash/core/server` | default (`.bodash/`, or `BODASH_DATA_DIR`) |
| Memory: `createMemoryStore()` | `@bodash/core/server` | `BODASH_DEMO=1` (seeded once, then read-only: `lib/demo.ts`), tests |
| Postgres: `connectPostgresStore(url, …)` | `@bodash/store-postgres` | `BODASH_DATABASE_URL` is set |
| Connections from env: `createEnvConnectionStore` | `@bodash/core/server` | `BODASH_CONNECTIONS` is set (replaces `config.json` connections) |

Every implementation takes `StoreOptions` (`createFileStore(dir, opts)`, `createMemoryStore(opts)`, `createPostgresStore(db, { connections, blocks })`): `blocks` (`BlockMigrations`: the catalog's promotions and which blocks exist) is consulted on every call, and views migrate with it on read and on save — promoted sandbox widgets move to the catalog block and back (`migratePromoted`, [views-acceptance.md](views-acceptance.md) › Promotion). `lib/store.ts` passes the one from `lib/plugins.ts`.

`describeStoreContract(name, make)` (`@bodash/core/testing`; `make(opts?)` gets the `StoreOptions`) runs the same scenarios against every implementation: CRUD, legacy view migration, promoted sandbox blocks (promotion in widgets and cards, fallback, idempotence, `origin`, revert and round trip, with a catalog that changes between calls), 20 concurrent dashboard pins, 15 concurrent view saves, concurrent progress events, the quiet-run restart, state operations, connections, and the sandbox block contract (concurrent saves, never-reused numbers, limits).

- `pnpm test` runs it on files, memory and Postgres in-process (PGlite).
- With `BODASH_TEST_DATABASE_URL`, `packages/store-postgres/src/server.test.ts` also runs it on a real server. Each test gets its own schema and the pool has 8 connections, so the locks are really contended.

### Files

`.bodash/` holds:

- `views.json` (`views.v<N>.json` = copy before a schema migration);
- `dashboard.json`;
- `scans/<repo>.json`, `progress/<repo>.json`;
- `state.json`;
- `config.json` (connections, mode 0600; `config.v<N>.json` = copy before a migration);
- `blocks/<id>/v<N>.json`.

Writes to one file are serialized in the process, and every write is atomic on disk (temporary file + `rename`). Sandbox block versions are allocated with `link()`, which is safe across processes, and removed versions become tombstones. The file store is meant for one instance: a second Portal process on the same directory is not coordinated, except for block versions.

### Postgres

The schema lives in `packages/store-postgres/src/migrations.ts`. It is migrated on first use under an advisory lock, so instances may start together. Never edit a shipped migration; add the next one.

| Table | Content |
|---|---|
| `views(id pk, spec jsonb, created_at, updated_at)` | one row per view; listed in creation order |
| `dashboard(id = 1, items jsonb)` | no row = `null` (never saved) |
| `scans(repo_id pk, scan jsonb, scanned_at)` | |
| `progress(repo_id pk, doc jsonb, updated_at)` | last run per repository |
| `dismissed(kind, id)`, `repo_connections(repo_id, connector, connection_id)`, `settings(key, value jsonb)` | state, one row per fact |
| `sandbox_block_versions(id, version, doc jsonb, js, css, sha256, created_at, deleted_at)` | `primary key (id, version)`; removed = `deleted_at` set |

**Consistency across instances:**

- `dashboard.update` runs under an advisory lock in a transaction. It does not use `FOR UPDATE`, because the row may not exist yet and `null` has to stay distinguishable.
- `progress.append` and `finish` run under a per-repository advisory lock.
- A sandbox block save runs under one lock that covers the version number (`max(version)` over all rows, deleted ones included) and the limits. The primary key is the last guard.
- `views.create` is `INSERT … ON CONFLICT DO NOTHING`.
- A view is saved as a whole: when two instances save the same view, the last write wins.

**Credentials never sit in the database in plain text.** Three sources, in this order: `BODASH_CONNECTIONS` (a JSON list `[{ "id": "github:default", "connector": "github", "name": "…", "credentials": { "token": "…" } }]`, read-only in the Portal, parse errors name the entry and never a value); with Postgres and `BODASH_ENCRYPTION_KEY`, the `connections` table, AES-256-GCM encrypted (`packages/core/src/server/secrets.ts`, `packages/store-postgres/src/connections.ts`; the record's immutable `uid` is the AAD, so renaming a connection id keeps it readable; `secret_ref = 'env:NAME'` points at an env variable holding the credentials as JSON — set with SQL only, never from a form; a missing or invalid variable lists the connection without credentials (logged once) and fails only fetches through it; the column is kept for a secrets-manager integration whose references are bound to the host on the manager's side); otherwise the local `config.json` (development; a production build with Postgres refuses it). Key handling, rotation and backup: [DEPLOY.md](DEPLOY.md). Writes send `pg_notify('bodash', 'connection:<id>')`, so other instances drop their caches.

**Pooling.** Each process has one `pg` pool (`BODASH_DATABASE_POOL_MAX`, default 5). On serverless every instance has its own pool: keep `max` low and put a pooler in front (Neon, Supabase, PgBouncer).

### Moving local data into Postgres

```bash
cp -a .bodash ../bodash-backup                      # it only reads, but keep a copy
BODASH_DATABASE_URL=postgres://… pnpm bodash store import [--from DIR] [--force]
```

`importStore` copies views, the dashboard, scans, state and sandbox blocks, keeping the version numbers (gaps included), so pinned widgets still match. It refuses a target that is not empty unless `--force` is given. It does not copy connections (use `BODASH_CONNECTIONS`) or scan progress (a live log). Trailing versions that were removed before the newest existing one are not recreated.

## Environment

| Variable | Effect |
|---|---|
| `BODASH_DATA_DIR` | file store directory (default `<workspace>/.bodash`) |
| `BODASH_DATABASE_URL` | use Postgres for all data |
| `BODASH_DATABASE_POOL_MAX` | pool size per process (default 5) |
| `BODASH_CONNECTIONS` | connections as JSON, read-only (deployments) |
| `BODASH_DEMO=1` | public demo: memory, seeded, read-only |
| `BODASH_TEST_DATABASE_URL` | runs the store contract on a real Postgres in `pnpm test` |

## Verified (stage 4b)

- **Setup.** Two production builds of the Portal (`next start` on :3010 and :3011) shared one local PostgreSQL 16, with `BODASH_CONNECTIONS` and data imported from `.bodash`.
- **Through two fresh MCP processes, one per instance:**
  - 6 views created in parallel, alternating instances;
  - the same id created from both at once: one 201, one 409;
  - 6 cards pinned in parallel from both: all 6 on the dashboard, as seen by both;
  - 6 versions of one sandbox block saved in parallel from both: versions 1–6, no gaps.
- **On both instances:** the sandbox view rendered live GitHub data, and the Connections page showed the env notice instead of forms.
- **Same build:** `BODASH_DEMO=1` (seeded, writes 403) and the file store (create 201, duplicate 409, pin) still worked.
