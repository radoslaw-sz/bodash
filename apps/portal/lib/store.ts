import "server-only"
import type { PortalStore } from "@bodash/core"
import { createEnvConnectionStore, createFileStore, createMemoryStore, ENV_CONNECTIONS, ENV_ENCRYPTION_KEY, keyringFromEnv } from "@bodash/core/server"
import { createPostgresStore, ENV_DATABASE_URL } from "@bodash/store-postgres"
import { getDb } from "./db"
import { guardSeeded, isDemo } from "./demo"
import { applyConnectorAliases } from "@bodash/core"
import { blockMigrations } from "./plugins"

/**
 * The one place that picks where the Portal keeps its data (docs/STORE.md):
 * - `BODASH_DEMO=1` → memory, seeded once and then read-only (public demo);
 * - `BODASH_DATABASE_URL` → Postgres (several instances share it; `BODASH_DATABASE_POOL_MAX`, default 5);
 * - otherwise → files in `.bodash/` (`BODASH_DATA_DIR`).
 * Connections (credentials): `BODASH_CONNECTIONS` when it is set — read-only,
 * never stored; with Postgres and `BODASH_ENCRYPTION_KEY`, encrypted in the
 * database; otherwise `.bodash/config.json` (development only — a production
 * build with Postgres refuses to keep credentials in a file).
 * Everything else uses `store` and never an implementation directly. Every
 * implementation migrates views with the catalog's promoted blocks.
 */
function pick(): PortalStore {
  const blocks = blockMigrations
  if (isDemo()) return guardSeeded(createMemoryStore({ blocks }))
  const files = createFileStore(undefined, { blocks })
  const fromEnv = process.env[ENV_CONNECTIONS]
  const envConnections = fromEnv ? createEnvConnectionStore(fromEnv) : undefined
  const db = process.env[ENV_DATABASE_URL] ? getDb() : undefined
  if (db) {
    const keyring = keyringFromEnv()
    if (!envConnections && !keyring) {
      if (process.env.NODE_ENV === "production")
        throw new Error(`Credentials are stored encrypted in the database: set ${ENV_ENCRYPTION_KEY} (\`openssl rand -base64 32\`) or ${ENV_CONNECTIONS}.`)
      return createPostgresStore(db, { connections: files.connections, blocks })
    }
    return createPostgresStore(db, { connections: envConnections, keyring, blocks })
  }
  return { ...files, connections: envConnections ?? files.connections }
}

/** Why connections cannot be changed here (env-managed, public demo), or undefined. */
export const connectionsReadOnly = () => store.connections.readOnly

// One instance per process, also across dev reloads of this module.
const g = globalThis as { __bodashStore?: PortalStore }
export const store: PortalStore = (g.__bodashStore ??= created())

/** Picks the store and, once per process, moves what a renamed connector left under its old id (connections, repository picks). */
function created(): PortalStore {
  const s = pick()
  if (!isDemo() && Object.keys(blockMigrations.connectorAliases ?? {}).length)
    void applyConnectorAliases(s, blockMigrations.connectorAliases!).catch((e: Error) => console.error(`[bodash] connector rename migration failed: ${e.message}`))
  return s
}
