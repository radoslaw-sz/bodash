import "server-only"

import { cacheState, type CachePolicy } from "@bodash/core"
import { after } from "next/server"

/**
 * Cache of whole widget sources (fetch + range + transform + enrichment),
 * stale-while-revalidate: opening a view within the source's TTL makes no
 * request at all; after it, the stale result is served at once and refreshed
 * in the background. In memory — the Portal is one self-hosted process.
 * Keys are built by the caller and include everything that changes the
 * result (source, scope, repositories, connection credentials).
 */

const MAX_ENTRIES = 300

interface Entry {
  value: unknown
  at: number
  /** e.g. view ids — `invalidate(tag)` drops every entry carrying it. */
  tags: Set<string>
}

const entries = new Map<string, Entry>()
const inflight = new Map<string, Promise<unknown>>()

function remember(key: string, value: unknown, tags: string[]) {
  const prev = entries.get(key)
  entries.delete(key)
  entries.set(key, { value, at: Date.now(), tags: new Set([...(prev?.tags ?? []), ...tags]) })
  while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!)
}

function load<T>(key: string, tags: string[], loader: () => Promise<T>): Promise<T> {
  const pending = inflight.get(key)
  if (pending) return pending as Promise<T>
  const run = loader()
    .then((value) => {
      remember(key, value, tags)
      return value
    })
    .finally(() => inflight.delete(key))
  inflight.set(key, run)
  return run
}

/** Runs `task` after the response is sent (Next `after`), or right away outside a request. */
function inBackground(task: () => Promise<unknown>) {
  const run = () => task().catch(() => undefined) // a failed refresh keeps the stale entry
  try {
    after(run)
  } catch {
    void run()
  }
}

export interface Cached<T> {
  value: T
  /** When the served value was fetched (ms). */
  fetchedAt: number
  /** Older than the TTL: a refresh is running in the background. */
  stale: boolean
}

export async function cached<T>(key: string, policy: CachePolicy, loader: () => Promise<T>, opts: { tags?: string[]; force?: boolean } = {}): Promise<Cached<T>> {
  const tags = opts.tags ?? []
  const hit = opts.force ? undefined : entries.get(key)
  const state = cacheState(hit?.at, Date.now(), policy)
  if (hit && state !== "expired") {
    for (const t of tags) hit.tags.add(t)
    if (state === "stale") inBackground(() => load(key, tags, loader))
    return { value: hit.value as T, fetchedAt: hit.at, stale: state === "stale" }
  }
  const value = await load(key, tags, loader)
  return { value, fetchedAt: entries.get(key)?.at ?? Date.now(), stale: false }
}

/** Drops every entry tagged `tag` (e.g. a view's sources before a manual refresh). */
export function invalidate(tag: string) {
  for (const [key, e] of entries) if (e.tags.has(tag)) entries.delete(key)
}
