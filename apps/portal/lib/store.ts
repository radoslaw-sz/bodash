import "server-only"
import type { PortalStore } from "@bodash/core"
import { createEnvConnectionStore, createFileStore, createMemoryStore, ENV_CONNECTIONS } from "@bodash/core/server"
import { guardSeeded, isDemo } from "./demo"

/**
 * The one place that picks where the Portal keeps its data (docs/STORE.md):
 * - `BODASH_DEMO=1` → memory, seeded once and then read-only (public demo);
 * - otherwise → files in `.bodash/` (`BODASH_DATA_DIR`).
 * Connections (credentials) come from `BODASH_CONNECTIONS` when it is set —
 * read-only, never stored — and from the data store otherwise.
 * Everything else uses `store` and never an implementation directly.
 */
function pick(): PortalStore {
  if (isDemo()) return guardSeeded(createMemoryStore())
  const data = createFileStore()
  const fromEnv = process.env[ENV_CONNECTIONS]
  return fromEnv ? { ...data, connections: createEnvConnectionStore(fromEnv) } : data
}

/** Why connections cannot be changed here (env-managed, public demo), or undefined. */
export const connectionsReadOnly = () => store.connections.readOnly

// One instance per process, also across dev reloads of this module.
const g = globalThis as { __bodashStore?: PortalStore }
export const store: PortalStore = (g.__bodashStore ??= pick())
