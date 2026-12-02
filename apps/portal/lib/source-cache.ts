import "server-only"

import { createSwrCache } from "@bodash/core"
import { after } from "next/server"

/**
 * Source caches (stale-while-revalidate, in memory — the Portal is one
 * self-hosted process): widget results (fetch + range + transform +
 * enrichment) and, below them, raw fetches shared by every widget with the
 * same fetch plan. Keys are built by the gateway and contain credentials
 * only as a hash. Background refreshes run after the response (`after`).
 */

/** Runs `task` after the response is sent, or right away outside a request. */
function inBackground(task: () => Promise<unknown>) {
  try {
    after(task)
  } catch {
    void task()
  }
}

/** L1: what a widget renders. */
export const widgetCache = createSwrCache({ maxEntries: 300, background: inBackground })
/** L2: what a fetch plan returned — shared across widgets, deduplicated while in flight. */
export const fetchCache = createSwrCache({ maxEntries: 200, background: inBackground })

export type { Cached } from "@bodash/core"

/** Drops every entry tagged `tag` in both layers (e.g. a view's sources before a manual refresh). */
export function invalidate(tag: string) {
  widgetCache.invalidate(tag)
  fetchCache.invalidate(tag)
}

/** Drops both layers entirely — used when another instance announced a change (or notifications were missed). */
export function clearAll() {
  widgetCache.clear()
  fetchCache.clear()
}
