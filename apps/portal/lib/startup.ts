import fs from "node:fs"
import path from "node:path"
import { authConfig, createFileStore, dataDir, ENV_LICENSE_KEY, keyringFromEnv, LICENSE_PUBLIC_KEY, setLicense, verifyLicense } from "@bodash/core/server"
import { createPostgresConnectionStore, ENV_DATABASE_URL, LOCK, migrate, type Db } from "@bodash/store-postgres"
import { getDb } from "./db"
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
  try {
    const auth = authConfig()
    if (!auth.enabled && process.env.NODE_ENV === "production") console.warn(`[bodash] AUTH IS OFF (${auth.reason}): anyone who can reach this instance can use it.`)
  } catch (e) {
    console.error(`[bodash] ${(e as Error).message}`)
    process.exit(1)
  }

  // Paid features (ee/) are unlocked by a licence key checked offline; an expired one makes them read-only, a bad one is logged and ignored.
  const license = verifyLicense(process.env[ENV_LICENSE_KEY], LICENSE_PUBLIC_KEY)
  setLicense(license)
  if (license.status === "invalid") console.error(`[bodash] ${ENV_LICENSE_KEY} ignored: ${license.reason}`)
  else if (license.status === "expired") console.warn(`[bodash] the licence for ${license.payload.customer} expired: paid features are read-only`)

  const db = getDb()
  if (!db) {
    state.ready = true
    return
  }
  try {
    await migrate(db)
    const ring = keyringFromEnv()
    if (ring) {
      const conns = createPostgresConnectionStore(db, ring)
      const key = await conns.checkKey()
      if (!key.ok) state.errors.push(key.error)
      else await importConfigFile(db, conns, state.notes)
    }
    startListening(process.env[ENV_DATABASE_URL_DIRECT] ?? process.env[ENV_DATABASE_URL]!)
    startTelemetry(db)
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
