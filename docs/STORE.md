# Store: what lives where, and the way to Postgres

Status: stage 4 (2026-12-01). Sandbox blocks are behind an interface. The rest of the store is not yet (proposal below).

## Sandbox blocks: `SandboxBlockStore`

Interface in `packages/core/src/sandbox.ts`:

| Method | Contract |
|---|---|
| `save(input, compiled, author)` | Stores the next version of `input.id` and returns it. Numbers grow and are never reused. Throws `SandboxLimitError` over the limits (100 blocks, 50 existing versions per block). |
| `get(id, version?)` | One version; without `version`, the newest existing one. |
| `list()` | The newest version of every block. |
| `versions(id)` | Every existing version, oldest first. |
| `removeVersion(id, version)` | Deletes one version; its number stays taken. |
| `remove(id)` | Deletes the block and all its versions. |

Rules the rest of the Portal relies on:

- **Versions are immutable.** That is why the bundle route and the separate-origin frame are cached as `immutable` per `id/version`, and why compiled props schemas are memoized per version in the process.
- **The store knows nothing about views.** Whether a version is in use (`sandboxUsage`) is checked by the Portal (`apps/portal/lib/sandbox.ts`) before it calls `removeVersion` / `remove`.
- **The implementation is picked in one place:** `getSandboxBlockStore()` in `apps/portal/lib/sandbox.ts`. Compiling (`@bodash/sandbox/compile`), the frame (`frame.ts`, `host.ts`), the bridge (`/api/sandbox/query`) and the routes only use the interface.
- **Nothing else touches files.** The compiled JS is served from the store (`/api/sandbox-blocks/:id/:version/bundle`, or `/sandbox/frame/...`). The runtime is a static asset of the build (`@bodash/sandbox/runtime`, served at `/sandbox/runtime.<hash>.(js|css)`). The Tailwind input for compiling a block's CSS is inlined into that same build output.
- **In-process caches are optimizations only.** The client keeps bundles by `id@version` and the server keeps zod schemas per version; neither is ever a source of truth. Limits are counted by the store.

### File implementation (today)

`createFileSandboxBlockStore()` stores data in `.bodash/blocks/<id>/v<N>.json`, one file per version (input, compiled JS/CSS, sha256, author, createdAt).

- **Allocating a version.** The file is written to a temporary name, then `link()`ed to `v<N>.json`. `link` fails with `EEXIST` when another process took the number, and the store then retries with N+1. A reader never sees a half-written file.
- **Removing a version** replaces the file with a tombstone `{ "deleted": true, "deletedAt" }` through `writeFileAtomic`, so the number is never handed out again.
- **Limits.** The limit checks read the directory first. Two processes saving at the same moment could both pass the check and exceed it by one. The database version closes this inside a transaction.

### Postgres: what is needed

1. Table:

   ```sql
   create table sandbox_block_versions (
     id          text        not null,
     version     integer     not null,
     input       jsonb       not null,   -- title, description, code, props, inputs, fieldRefs, examples
     js          text        not null,
     css         text        not null,
     sha256      text        not null,
     author      jsonb       not null,
     created_at  timestamptz not null default now(),
     deleted_at  timestamptz,
     primary key (id, version)
   );
   ```

2. `save`: in one transaction, `select max(version) … where id = $1 for update` (counting deleted rows too, so numbers are never reused), check the limits (`count(*) where deleted_at is null`), then `insert`. The primary key is the guard if two instances race.
3. `get` / `versions` / `list` filter on `deleted_at is null`. `list` is `distinct on (id) … order by id, version desc`.
4. `removeVersion` sets `deleted_at`, and `remove` deletes all rows of the id.
5. A `createPgSandboxBlockStore(pool)` and one line in `getSandboxBlockStore()` (chosen by env, e.g. `BODASH_DATABASE_URL`). Nothing in compile, frame, host or bridge changes.
6. Reuse the store's contract tests (`packages/core/src/server/sandbox-store.test.ts`) against the new implementation: concurrent saves, never-reused numbers, limits.

## The rest of the store: proposal for stage 4b (not done)

`packages/core/src/server/store.ts` is a set of module functions over JSON files, imported by the gateway as `store.*`. Every write reads the whole file, modifies it and writes it back atomically. That is safe for one process. With several instances, the last writer wins and the others' changes are lost.

Recommendation: do it as a **separate stage 4b**, not inside stage 4. Its risk is in user data (migrations of `config.json` with secrets, `views.json` v3), not in the sandbox.

| Area | Interface (sketch) | Notes |
|---|---|---|
| Views | `ViewStore`: `list`, `get`, `save(view)` (upsert one), `delete` | Migration on read stays (`migrateViewInput`). The card cleanup in `deleteView` becomes a transaction across views and dashboard. |
| Dashboard | `DashboardStore`: `get`, `save(items)` | Small, one row. |
| Scans, progress | `ScanStore`: per repository; `ProgressStore`: append event, finish, list | Progress is append-heavy: a table of events instead of a whole file. |
| State | `StateStore`: dismissed, repoConnections, onboardingSkipped as separate operations | Today one file; operations remove the read-modify-write races. |
| Config (connections + secrets) | `ConnectionStore`: list, get, save, delete | Secrets need encryption at rest (a key from env) or an external secret store. Never in the same table in plain text. |

Order: interfaces with file implementations and no behaviour change (one commit per area, existing tests plus contract tests), then the Postgres implementations behind an env switch. Before any migration, take a copy of `.bodash`.
