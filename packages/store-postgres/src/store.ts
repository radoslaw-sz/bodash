import {
  checkSandboxLimits,
  DashboardSchema,
  emptyPortalState,
  finishedProgress,
  migrateViewInput,
  nextProgress,
  ScanProgressSchema,
  ScanResultSchema,
  SandboxBlockVersionSchema,
  sandboxVersion,
  ViewSpecSchema,
  type ConnectionStore,
  type Dashboard,
  type PortalState,
  type PortalStore,
  type SandboxBlockStore,
  type SandboxBlockVersion,
  type ScanProgress,
  type BlockMigrations,
  type ViewSpec,
} from "@bodash/core"
import type { Keyring } from "@bodash/core/server"
import { createPostgresConnectionStore } from "./connections"
import type { Db, Queryable } from "./db"
import { LOCK, migrate } from "./migrations"

/**
 * PortalStore on Postgres, for deployments with several Portal instances.
 * Atomic where the Portal needs it: `dashboard.update` and `progress.append`
 * run under advisory locks, sandbox block versions under one lock (numbers
 * never reused — removed versions keep their row with `deleted_at`), and
 * `views.create` refuses a taken id. Connections (credentials) never go into
 * the database in plain text: the caller passes either a ConnectionStore (env,
 * local file) or a `keyring`, and credentials are then stored encrypted
 * (./connections.ts).
 * The schema is migrated on first use (./migrations.ts).
 */

/** 32-bit FNV-1a, for per-key advisory locks. */
const lockKey = (s: string) => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h | 0
}

const missingKeyring = (): never => {
  throw new Error("Postgres store needs connections: pass a ConnectionStore (BODASH_CONNECTIONS) or an encryption key (BODASH_ENCRYPTION_KEY)")
}

const json = (v: unknown) => JSON.stringify(v)
const lock = (tx: Queryable, what: number) => tx.query("select pg_advisory_xact_lock($1, $2)", [LOCK.app, what])

export function createPostgresStore(db: Db, opts: { connections?: ConnectionStore; keyring?: Keyring; blocks?: BlockMigrations }): PortalStore {
  let ready: Promise<void> | undefined
  /** Migrates once per process before the first query; a failed attempt is retried by the next call. */
  const init = () => (ready ??= migrate(db).catch((err) => ((ready = undefined), Promise.reject(err))))
  const q = async <T>(sql: string, params?: unknown[]) => (await init(), (await db.query<T>(sql, params)).rows)
  const tx = async <T>(fn: (tx: Queryable) => Promise<T>) => (await init(), db.transaction(fn))

  const toView = (spec: unknown): ViewSpec => ViewSpecSchema.parse(migrateViewInput(spec, opts.blocks))
  const newView = (input: unknown) => ViewSpecSchema.parse(migrateViewInput({ ...(input as object), updatedAt: new Date().toISOString() }, opts.blocks))

  const readDashboard = async (t: Queryable): Promise<Dashboard | null> => {
    const [row] = (await t.query<{ items: unknown }>("select items from dashboard where id = 1")).rows
    return row ? DashboardSchema.parse({ items: row.items }) : null
  }
  const writeDashboard = async (t: Queryable, input: Dashboard): Promise<Dashboard> => {
    const dashboard = DashboardSchema.parse(input)
    await t.query("insert into dashboard (id, items) values (1, $1::jsonb) on conflict (id) do update set items = excluded.items, updated_at = now()", [json(dashboard.items)])
    return dashboard
  }

  const readProgress = async (t: Queryable, repoId: string): Promise<ScanProgress | null> => {
    const [row] = (await t.query<{ doc: unknown }>("select doc from progress where repo_id = $1", [repoId])).rows
    return row ? ScanProgressSchema.parse(row.doc) : null
  }
  const writeProgress = (t: Queryable, p: ScanProgress) =>
    t.query("insert into progress (repo_id, doc, updated_at) values ($1, $2::jsonb, $3) on conflict (repo_id) do update set doc = excluded.doc, updated_at = excluded.updated_at", [
      p.repoId,
      json(ScanProgressSchema.parse(p)),
      p.updatedAt,
    ])

  const sandboxBlocks: SandboxBlockStore = (() => {
    type Row = { doc: unknown; js: string; css: string; sha256: string }
    const toVersion = (r: Row): SandboxBlockVersion => SandboxBlockVersionSchema.parse({ ...(r.doc as object), compiled: { js: r.js, css: r.css, sha256: r.sha256 } })
    const cols = "doc, js, css, sha256"
    return {
      save: (input, compiled, author) =>
        tx(async (t) => {
          // One lock for all saves: the block-count limit spans ids, and saves are rare.
          await lock(t, LOCK.sandbox)
          const [counts] = (
            await t.query<{ versions: number; blocks: number; last: number | null }>(
              `select
                 (select count(*) from sandbox_block_versions where id = $1 and deleted_at is null)::int as versions,
                 (select count(distinct id) from sandbox_block_versions where deleted_at is null)::int as blocks,
                 (select max(version) from sandbox_block_versions where id = $1) as last`,
              [input.id],
            )
          ).rows
          checkSandboxLimits(input.id, Number(counts!.versions), Number(counts!.blocks))
          const saved = sandboxVersion(input, compiled, author, Number(counts!.last ?? 0) + 1)
          const { compiled: c, ...doc } = saved
          await t.query(`insert into sandbox_block_versions (id, version, ${cols}) values ($1, $2, $3::jsonb, $4, $5, $6)`, [saved.id, saved.version, json(doc), c.js, c.css, c.sha256])
          return saved
        }),
      async get(id, version) {
        const rows =
          version === undefined
            ? await q<Row>(`select ${cols} from sandbox_block_versions where id = $1 and deleted_at is null order by version desc limit 1`, [id])
            : await q<Row>(`select ${cols} from sandbox_block_versions where id = $1 and version = $2 and deleted_at is null`, [id, version])
        return rows[0] && toVersion(rows[0])
      },
      list: async () => (await q<Row>(`select distinct on (id) ${cols} from sandbox_block_versions where deleted_at is null order by id, version desc`)).map(toVersion),
      versions: async (id) => (await q<Row>(`select ${cols} from sandbox_block_versions where id = $1 and deleted_at is null order by version`, [id])).map(toVersion),
      removeVersion: async (id, version) =>
        (await q("update sandbox_block_versions set deleted_at = now() where id = $1 and version = $2 and deleted_at is null returning 1", [id, version])).length > 0,
      remove: async (id) => (await q("update sandbox_block_versions set deleted_at = now() where id = $1 and deleted_at is null returning 1", [id])).length > 0,
    }
  })()

  const uuidOrNull = (v: string | undefined) => (v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null)

  return {
    views: {
      list: async () => (await q<{ spec: unknown }>("select spec from views order by created_at, id")).map((r) => toView(r.spec)),
      async get(id) {
        const [row] = await q<{ spec: unknown }>("select spec from views where id = $1", [id])
        return row && toView(row.spec)
      },
      async create(input, by) {
        const view = newView(input)
        const rows = await q("insert into views (id, spec, created_by, updated_by) values ($1, $2::jsonb, $3, $3) on conflict (id) do nothing returning 1", [view.id, json(view), uuidOrNull(by)])
        return rows.length ? view : undefined
      },
      async save(input, by) {
        const view = newView(input)
        // The creator stays; the last editor changes. An unknown editor (a save without an actor) leaves both as they were.
        await q(
          "insert into views (id, spec, created_by, updated_by) values ($1, $2::jsonb, $3, $3) on conflict (id) do update set spec = excluded.spec, updated_at = now(), updated_by = coalesce($3, views.updated_by)",
          [view.id, json(view), uuidOrNull(by)],
        )
        return view
      },
      async authors() {
        const rows = await q<{ id: string; created_by: string | null; updated_by: string | null }>("select id, created_by, updated_by from views")
        return Object.fromEntries(rows.map((r) => [r.id, { createdBy: r.created_by, updatedBy: r.updated_by }]))
      },
      delete: async (id) => (await q("delete from views where id = $1 returning 1", [id])).length > 0,
    },
    dashboard: {
      get: async () => (await init(), readDashboard(db)),
      save: async (input) => (await init(), writeDashboard(db, input)),
      // An advisory lock, not FOR UPDATE: the row may not exist yet, and `null` (never saved) must stay distinguishable.
      update: (fn) =>
        tx(async (t) => {
          await lock(t, LOCK.dashboard)
          return writeDashboard(t, await fn(await readDashboard(t)))
        }),
    },
    scans: {
      list: async () =>
        (await q<{ scan: unknown }>("select scan from scans order by scanned_at desc nulls last, repo_id")).map((r) => ScanResultSchema.parse(r.scan)),
      async get(repoId) {
        const [row] = await q<{ scan: unknown }>("select scan from scans where repo_id = $1", [repoId])
        return row ? ScanResultSchema.parse(row.scan) : null
      },
      async save(input) {
        const scan = ScanResultSchema.parse(input)
        scan.scannedAt ??= new Date().toISOString()
        await q("insert into scans (repo_id, scan, scanned_at) values ($1, $2::jsonb, $3) on conflict (repo_id) do update set scan = excluded.scan, scanned_at = excluded.scanned_at", [
          scan.repo.id,
          json(scan),
          scan.scannedAt,
        ])
        return scan
      },
      delete: async (repoId) => (await q("delete from scans where repo_id = $1 returning 1", [repoId])).length > 0,
    },
    progress: {
      get: async (repoId) => (await init(), readProgress(db, repoId)),
      list: async () => (await q<{ doc: unknown }>("select doc from progress order by updated_at desc")).map((r) => ScanProgressSchema.parse(r.doc)),
      append: (event) =>
        tx(async (t) => {
          await t.query("select pg_advisory_xact_lock($1, $2)", [LOCK.app, lockKey(`progress:${event.repoId}`) ^ LOCK.progress])
          const next = nextProgress(await readProgress(t, event.repoId), event)
          await writeProgress(t, next)
          return next
        }),
      finish: (repoId, repoName, message) =>
        tx(async (t) => {
          await t.query("select pg_advisory_xact_lock($1, $2)", [LOCK.app, lockKey(`progress:${repoId}`) ^ LOCK.progress])
          const done = finishedProgress(await readProgress(t, repoId), repoName, message)
          if (done) await writeProgress(t, done)
        }),
      delete: async (repoId) => {
        await q("delete from progress where repo_id = $1", [repoId])
      },
    },
    state: {
      async get(): Promise<PortalState> {
        const [dismissed, picks, settings] = await Promise.all([
          q<{ kind: string; id: string }>("select kind, id from dismissed order by kind, id"),
          q<{ repo_id: string; connector: string; connection_id: string }>("select repo_id, connector, connection_id from repo_connections order by repo_id, connector"),
          q<{ key: string; value: unknown }>("select key, value from settings"),
        ])
        const state = emptyPortalState()
        for (const d of dismissed) if (d.kind === "integrations" || d.kind === "views") state.dismissed[d.kind].push(d.id)
        for (const p of picks) (state.repoConnections[p.repo_id] ??= {})[p.connector] = p.connection_id
        state.onboardingSkipped = settings.find((s) => s.key === "onboardingSkipped")?.value === true
        return state
      },
      async setRepoConnection(repoId, connectorId, connectionId) {
        if (connectionId)
          await q("insert into repo_connections (repo_id, connector, connection_id) values ($1, $2, $3) on conflict (repo_id, connector) do update set connection_id = excluded.connection_id", [
            repoId,
            connectorId,
            connectionId,
          ])
        else await q("delete from repo_connections where repo_id = $1 and connector = $2", [repoId, connectorId])
      },
      async setOnboardingSkipped(skipped) {
        await q("insert into settings (key, value) values ('onboardingSkipped', $1::jsonb) on conflict (key) do update set value = excluded.value", [json(skipped)])
      },
      async setDismissed(kind, id, dismissed) {
        if (dismissed) await q("insert into dismissed (kind, id) values ($1, $2) on conflict do nothing", [kind, id])
        else await q("delete from dismissed where kind = $1 and id = $2", [kind, id])
      },
      async forgetConnection(connectionId) {
        await q("delete from repo_connections where connection_id = $1", [connectionId])
      },
    },
    connections: opts.connections ?? createPostgresConnectionStore(db, opts.keyring ?? missingKeyring(), init),
    sandboxBlocks,
  }
}
