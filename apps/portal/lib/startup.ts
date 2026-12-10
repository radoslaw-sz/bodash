import fs from "node:fs"
import path from "node:path"
import { authConfig, breakGlassMode, createFileStore, dataDir, DEFAULT_WORKSPACE_ID, getEntitlements, keyringFromEnv } from "@bodash/core/server"
import { createPostgresConnectionStore, createUserStore, ENV_DATABASE_URL, LOCK, migrate, type Db } from "@bodash/store-postgres"
import { getDb } from "./db"
import { startMembershipChecks } from "./github-sync"
import { ENV_DATABASE_URL_DIRECT, startListening } from "./listen"
import { startTelemetry } from "./telemetry"
import { startupState } from "./startup-state"

/**
 * Work done once per process at start-up (instrumentation.ts), with the
 * outcome kept for /api/health: a failed migration or a wrong encryption key
 * leaves the instance unhealthy (503), so an orchestrator sends it no
 * traffic. Does not import ./store (that is a server-only module).
 */
export async function startup(): Promise<void> {
  const state = startupState()
  // Auth misconfiguration is fatal: better no server than an open one.
  let breakGlass: string = "form"
  try {
    const auth = authConfig()
    breakGlass = breakGlassMode()
    if (!auth.enabled && process.env.NODE_ENV === "production") console.warn(`[bodash] AUTH IS OFF (${auth.reason}): anyone who can reach this instance can use it.`)
  } catch (e) {
    console.error(`[bodash] ${(e as Error).message}`)
    process.exit(1)
  }

  const db = getDb()
  if (!db) {
    if (breakGlass === "off") {
      console.error("[bodash] BODASH_BREAK_GLASS=off needs accounts, which need Postgres (BODASH_DATABASE_URL): nobody could sign in.")
      process.exit(1)
    }
    state.ready = true
    return
  }
  try {
    await migrate(db)
    await checkAccounts(db, breakGlass as string)
    const ring = keyringFromEnv()
    if (ring) {
      const conns = createPostgresConnectionStore(db, ring)
      const key = await conns.checkKey()
      if (!key.ok) state.errors.push(key.error)
      else await importConfigFile(db, conns, state.notes)
    }
    startListening(process.env[ENV_DATABASE_URL_DIRECT] ?? process.env[ENV_DATABASE_URL]!)
    startTelemetry(db)
    startMembershipChecks()
  } catch (e) {
    state.errors.push(`start-up failed: ${(e as Error).message}`)
  }
  state.ready = state.errors.length === 0
  for (const err of state.errors) console.error(`[bodash] ${err}`)
  for (const note of state.notes) console.log(`[bodash] ${note}`)
}

/** One-time import of `$BODASH_DATA_DIR/config.json` (older, file-based credentials) into the encrypted table, under an advisory lock. */
async function importConfigFile(db: Db, conns: ReturnType<typeof createPostgresConnectionStore>, notes: string[]) {
  const file = path.join(dataDir(), "config.json")
  if (!fs.existsSync(file)) return
  await db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock($1, $2)", [LOCK.app, LOCK.importConfig])
    if (!fs.existsSync(file)) return // another instance got here first
    if ((await conns.list()).length > 0) return
    const found = await createFileStore().connections.list()
    for (const c of found) await conns.save(c)
    fs.renameSync(file, `${file}.migrated`)
    notes.push(`imported ${found.length} connection(s) from ${file} (renamed to config.json.migrated)`)
  })
}

/**
 * With the instance password turned off (`BODASH_BREAK_GLASS=off`) somebody must still be able to sign in as owner,
 * or nobody can ever manage this instance: refuse to start without one. Also keeps the audit log to its retention.
 */
async function checkAccounts(db: Db, breakGlass: string) {
  const users = createUserStore(db)
  if (breakGlass === "off" && !(await users.list()).some((m) => m.role === "owner" && !m.disabled)) {
    console.error(
      "[bodash] BODASH_BREAK_GLASS=off, but there is no active owner. Create one first, e.g.: docker compose exec app bodash user invite --role owner, open the link it prints, then restart.",
    )
    process.exit(1)
  }
  const prune = () => users.audit.prune(getEntitlements(DEFAULT_WORKSPACE_ID).auditRetentionDays).catch(() => 0)
  await prune()
  setInterval(prune, 24 * 3600 * 1000).unref()
}
