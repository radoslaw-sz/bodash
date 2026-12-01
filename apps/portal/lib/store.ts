import "server-only"
import type { PortalStore } from "@bodash/core"
import { createFileStore, createMemoryStore } from "@bodash/core/server"
import { guardSeeded, isDemo } from "./demo"

/**
 * The one place that picks where the Portal keeps its data (docs/STORE.md):
 * - `BODASH_DEMO=1` → memory, seeded once and then read-only (public demo);
 * - otherwise → files in `.bodash/` (`BODASH_DATA_DIR`).
 * Everything else uses `store` and never an implementation directly.
 */
function pick(): PortalStore {
  if (isDemo()) return guardSeeded(createMemoryStore())
  return createFileStore()
}

// One instance per process, also across dev reloads of this module.
const g = globalThis as { __bodashStore?: PortalStore }
export const store: PortalStore = (g.__bodashStore ??= pick())
