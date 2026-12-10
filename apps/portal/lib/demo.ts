import { AsyncLocalStorage } from "node:async_hooks"
import type { PortalStore } from "@bodash/core"
import { DemoReadOnlyError, type MemoryStore } from "@bodash/core/server"

export { DemoReadOnlyError }

/** Set once on the public demo deployment. Local `pnpm dev` leaves it unset. */
export const isDemo = () => process.env.BODASH_DEMO === "1"

/** What the demo says instead of a connection form. */
export const DEMO_READ_ONLY = "This public demo uses sample data and does not accept tokens."

/** True while the seed that called `startDemoSeed` is on the stack, including across its awaits. */
const seeding = new AsyncLocalStorage<true>()
let ready: Promise<void> | undefined
let seeded: MemoryStore | undefined

/** Methods that only read; everything else writes. */
const READS = new Set(["list", "get", "versions", "configuredConnectorIds", "authors"])

type AnyFn = (...args: unknown[]) => Promise<unknown>

function guardPart<T extends object>(part: T): T {
  return Object.fromEntries(
    Object.entries(part).map(([name, value]) => {
      if (typeof value !== "function") return [name, value]
      const fn = value as AnyFn
      const wrapped: AnyFn = READS.has(name)
        ? async (...args) => {
            if (!seeding.getStore() && ready) await ready
            return fn(...args)
          }
        : async (...args) => {
            if (seeding.getStore()) return fn(...args)
            if (ready) await ready
            throw new DemoReadOnlyError()
          }
      return [name, wrapped]
    }),
  ) as T
}

/**
 * The demo's memory store: reads wait until the seed finishes; writes run only
 * on the seed's call stack and every later write is refused — a new action
 * that writes is closed on the demo without a check of its own.
 */
export function guardSeeded(mem: MemoryStore): PortalStore {
  seeded = mem
  return {
    views: guardPart(mem.views),
    dashboard: guardPart(mem.dashboard),
    scans: guardPart(mem.scans),
    progress: guardPart(mem.progress),
    state: guardPart(mem.state),
    connections: Object.assign(guardPart(mem.connections), { readOnly: DEMO_READ_ONLY }),
    sandboxBlocks: guardPart(mem.sandboxBlocks),
  }
}

/** Runs `seed` once, with writes allowed, then locks the memory store. No-op unless the demo store is in use. */
export function startDemoSeed(seed: () => Promise<void>) {
  if (!seeded || ready) return
  const mem = seeded
  ready = seeding.run(true, async () => {
    try {
      await seed()
    } finally {
      mem.lock()
    }
  })
}

/** 403 for a mutating HTTP route on the public demo; `null` otherwise. */
export function demoDenied(): Response | null {
  if (!isDemo()) return null
  return Response.json({ error: "This public demo is read-only." }, { status: 403 })
}
