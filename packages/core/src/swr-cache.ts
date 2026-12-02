import { cacheState, type CachePolicy } from "./cache-policy"

/**
 * In-memory stale-while-revalidate cache with in-flight deduplication:
 * concurrent callers of one key share a single load (the promise is cached,
 * not only the result), a stale entry is served at once while one refresh
 * runs in the background, and failed loads are never stored. Entries carry
 * tags (e.g. view ids) so a view's entries can be dropped together.
 */

export interface Cached<T> {
  value: T
  /** When the served value was loaded (ms). */
  fetchedAt: number
  /** Older than the policy's fresh window: a refresh is running in the background. */
  stale: boolean
}

export interface SwrCache {
  cached<T>(key: string, policy: CachePolicy, loader: () => Promise<T>, opts?: { tags?: string[]; force?: boolean }): Promise<Cached<T>>
  invalidate(tag: string): void
  /** Drops everything (another instance changed something and notifications may have been missed). */
  clear(): void
  readonly size: number
}

export function createSwrCache(opts: { maxEntries?: number; now?: () => number; background?: (task: () => Promise<unknown>) => void } = {}): SwrCache {
  const maxEntries = opts.maxEntries ?? 300
  const now = opts.now ?? Date.now
  const background = opts.background ?? ((task) => void task().catch(() => undefined))
  const entries = new Map<string, { value: unknown; at: number; tags: Set<string> }>()
  const inflight = new Map<string, Promise<unknown>>()

  const remember = (key: string, value: unknown, tags: string[]) => {
    const prev = entries.get(key)
    entries.delete(key)
    entries.set(key, { value, at: now(), tags: new Set([...(prev?.tags ?? []), ...tags]) })
    while (entries.size > maxEntries) entries.delete(entries.keys().next().value!)
  }

  const load = <T>(key: string, tags: string[], loader: () => Promise<T>): Promise<T> => {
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

  return {
    async cached(key, policy, loader, o = {}) {
      const tags = o.tags ?? []
      const hit = o.force ? undefined : entries.get(key)
      const state = cacheState(hit?.at, now(), policy)
      if (hit && state !== "expired") {
        for (const t of tags) hit.tags.add(t)
        // A failed background refresh keeps the stale entry.
        if (state === "stale") background(() => load(key, tags, loader).catch(() => undefined))
        return { value: hit.value as never, fetchedAt: hit.at, stale: state === "stale" }
      }
      const value = await load(key, tags, loader)
      return { value, fetchedAt: entries.get(key)?.at ?? now(), stale: false }
    },
    invalidate(tag) {
      for (const [key, e] of entries) if (e.tags.has(tag)) entries.delete(key)
    },
    clear() {
      entries.clear()
    },
    get size() {
      return entries.size
    },
  }
}
