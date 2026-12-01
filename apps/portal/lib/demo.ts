import { AsyncLocalStorage } from "node:async_hooks"
import * as fileStore from "@bodash/core/server"
import { createMemoryStore, DemoReadOnlyError, type MemoryStore } from "@bodash/core/server"

export { DemoReadOnlyError }

/** Set once on the public demo deployment. Local `pnpm dev` leaves it unset and keeps the file store. */
export const isDemo = () => process.env.BODASH_DEMO === "1"

const memory = isDemo() ? createMemoryStore() : null

/** True while the seed that called `startDemoSeed` is on the stack, including across its awaits. */
const seeding = new AsyncLocalStorage<true>()
let ready: Promise<void> | undefined

type StoreFns = Pick<
  typeof fileStore,
  | "listViews"
  | "getView"
  | "saveView"
  | "deleteView"
  | "getDashboard"
  | "saveDashboard"
  | "listScans"
  | "getScan"
  | "saveScan"
  | "deleteScan"
  | "getProgress"
  | "listProgress"
  | "appendProgress"
  | "finishProgress"
  | "deleteProgress"
  | "getState"
  | "setRepoConnection"
  | "setOnboardingSkipped"
  | "setDismissed"
  | "listConnections"
  | "getConnection"
  | "saveConnection"
  | "deleteConnection"
  | "getCredentials"
  | "setCredentials"
  | "configuredConnectorIds"
>

/**
 * Reads wait until the seed finishes. Writes run only on the seed's call
 * stack; every later write is refused, so a new action that calls the store
 * is closed on the demo without its own check.
 */
function guard(mem: MemoryStore): StoreFns {
  const read = <T extends (...args: never[]) => Promise<unknown>>(fn: T): T =>
    (async (...args: Parameters<T>) => {
      if (!seeding.getStore() && ready) await ready
      return fn(...args)
    }) as T

  const write = <T extends (...args: never[]) => Promise<unknown>>(fn: T): T =>
    (async (...args: Parameters<T>) => {
      if (seeding.getStore()) return fn(...args)
      if (ready) await ready
      throw new DemoReadOnlyError()
    }) as T

  return {
    listViews: read(mem.listViews),
    getView: read(mem.getView),
    saveView: write(mem.saveView),
    deleteView: write(mem.deleteView),
    getDashboard: read(mem.getDashboard),
    saveDashboard: write(mem.saveDashboard),
    listScans: read(mem.listScans),
    getScan: read(mem.getScan),
    saveScan: write(mem.saveScan),
    deleteScan: write(mem.deleteScan),
    getProgress: read(mem.getProgress),
    listProgress: read(mem.listProgress),
    appendProgress: write(mem.appendProgress),
    finishProgress: write(mem.finishProgress),
    deleteProgress: write(mem.deleteProgress),
    getState: read(mem.getState),
    setRepoConnection: write(mem.setRepoConnection),
    setOnboardingSkipped: write(mem.setOnboardingSkipped),
    setDismissed: write(mem.setDismissed),
    listConnections: read(mem.listConnections),
    getConnection: read(mem.getConnection),
    saveConnection: write(mem.saveConnection),
    deleteConnection: write(mem.deleteConnection),
    getCredentials: read(mem.getCredentials),
    setCredentials: write(mem.setCredentials),
    configuredConnectorIds: read(mem.configuredConnectorIds),
  }
}

export const store: StoreFns = memory ? guard(memory) : fileStore

/** Runs `seed` once, with writes allowed, then locks the memory store. No-op unless `BODASH_DEMO=1`. */
export function startDemoSeed(seed: () => Promise<void>) {
  if (!memory || ready) return
  ready = seeding.run(true, async () => {
    try {
      await seed()
    } finally {
      memory.lock()
    }
  })
}

/** 403 for a mutating HTTP route on the public demo; `null` otherwise. */
export function demoDenied(): Response | null {
  if (!isDemo()) return null
  return Response.json({ error: "This public demo is read-only." }, { status: 403 })
}
