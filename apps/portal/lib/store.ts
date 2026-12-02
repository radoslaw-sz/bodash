import "server-only"
import type { PortalStore } from "@bodash/core"
import { createEnvConnectionStore, createFileStore, createMemoryStore, ENV_CONNECTIONS } from "@bodash/core/server"
import { connectPostgresStore, ENV_DATABASE_POOL_MAX, ENV_DATABASE_URL } from "@bodash/store-postgres"
import { guardSeeded, isDemo } from "./demo"
import { blockMigrations } from "./plugins"

/**
 * The one place that picks where the Portal keeps its data (docs/STORE.md):
 * - `BODASH_DEMO=1` → memory, seeded once and then read-only (public demo);
 * - `BODASH_DATABASE_URL` → Postgres (several instances share it; `BODASH_DATABASE_POOL_MAX`, default 5);
 * - otherwise → files in `.bodash/` (`BODASH_DATA_DIR`).
 * Connections (credentials) come from `BODASH_CONNECTIONS` when it is set —
 * read-only, never stored — and from `.bodash/config.json` otherwise.
 * Everything else uses `store` and never an implementation directly. Every
 * implementation migrates views with the catalog's promoted blocks.
 */
function pick(): PortalStore {
  const blocks = blockMigrations
  if (isDemo()) return guardSeeded(createMemoryStore({ blocks }))
  const files = createFileStore(undefined, { blocks })
  const fromEnv = process.env[ENV_CONNECTIONS]
  const connections = fromEnv ? createEnvConnectionStore(fromEnv) : files.connections
  const url = process.env[ENV_DATABASE_URL]
  if (url) return connectPostgresStore(url, { connections, blocks, max: Number(process.env[ENV_DATABASE_POOL_MAX]) || undefined }).store
  return { ...files, connections }
}

/** Why connections cannot be changed here (env-managed, public demo), or undefined. */
export const connectionsReadOnly = () => store.connections.readOnly

// One instance per process, also across dev reloads of this module.
const g = globalThis as { __bodashStore?: PortalStore }
export const store: PortalStore = (g.__bodashStore ??= pick())
