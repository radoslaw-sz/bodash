import { API_VERSION } from "@bodash/core"
import { getLicense, keyringFromEnv } from "@bodash/core/server"
import { createPostgresConnectionStore, MIGRATIONS } from "@bodash/store-postgres"
import { authorize, requestInfo } from "@/lib/auth"
import { getDb } from "@/lib/db"
import { extensionReport } from "@/lib/plugins"
import { startupState } from "@/lib/startup-state"
import { APP_VERSION } from "@/lib/version"

export const dynamic = "force-dynamic"

/** Who the licence is for and until when: never the key. */
function licenseSummary() {
  const l = getLicense()
  if (l.status === "none") return undefined
  if (l.status === "invalid") return { status: l.status, reason: l.reason }
  return {
    status: l.status,
    customer: l.payload.customer,
    features: l.payload.features,
    expires: new Date(l.payload.exp * 1000).toISOString().slice(0, 10),
    ...(l.status === "grace" ? { readOnlyInDays: l.readOnlyInDays } : {}),
  }
}

/**
 * Liveness for orchestrators: 200 `{ status: "ok" }`, or 503 when the
 * database is unreachable, a migration failed or the encryption key does not
 * match the stored data. Without a session or token that is all it says; the
 * details (version, store, key report) need to be signed in.
 */
export async function GET(req: Request) {
  const startup = startupState()
  const db = getDb()
  const errors = [...startup.errors]
  const notes = [...startup.notes]
  let migrated: number | undefined
  if (db) {
    try {
      const { rows } = await db.query<{ v: number | null }>("select max(version) as v from schema_migrations")
      migrated = Number(rows[0]?.v ?? 0)
      // Migrations only add, so an older image keeps working after a rollback — but say so.
      if (migrated > MIGRATIONS.length) notes.push(`The database is at migration ${migrated}, newer than this build (${MIGRATIONS.length}): you are running an older image than the data.`)
    } catch (e) {
      errors.push(`database: ${(e as Error).message}`)
    }
  }
  const healthy = startup.ready && errors.length === 0
  const status = healthy ? 200 : 503
  const decision = await authorize(requestInfo(req))
  if (!decision.ok) return Response.json({ status: healthy ? "ok" : "unhealthy" }, { status })
  const ring = keyringFromEnv()
  const keys = db && ring ? await createPostgresConnectionStore(db, ring).keyReport().catch(() => undefined) : undefined
  return Response.json(
    {
      status: healthy ? "ok" : "unhealthy",
      version: APP_VERSION,
      apiVersion: API_VERSION,
      store: db ? "postgres" : process.env.BODASH_DEMO === "1" ? "memory" : "files",
      migrations: db ? { applied: migrated, expected: MIGRATIONS.length } : undefined,
      encryption: ring ? { currentKey: ring.currentId, recordsPerKey: keys } : undefined,
      extensions: extensionReport.length ? extensionReport : undefined,
      license: licenseSummary(),
      errors,
      notes,
    },
    { status },
  )
}
