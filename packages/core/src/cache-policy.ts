import { z } from "zod"

/**
 * Freshness of cached source data (stale-while-revalidate): a fresh entry is
 * served as is; a stale one is served at once while a refresh runs in the
 * background; an expired one is fetched again before answering.
 */

const TTL = /^(\d+)([smh])$/
const TTL_MS = { s: 1_000, m: 60_000, h: 3_600_000 } as const

export const TtlSchema = z.string().regex(TTL, "e.g. '30s', '5m', '1h'").describe("Duration: '30s', '5m', '1h'")

export const ttlMs = (ttl: string): number => {
  const m = TTL.exec(ttl)
  if (!m) throw new Error(`Not a duration: ${ttl}`)
  return Number(m[1]) * TTL_MS[m[2] as keyof typeof TTL_MS]
}

export const RefreshSchema = z
  .object({ ttl: TtlSchema.optional().describe("How long fetched data counts as fresh (default: the connector's, usually 5m)") })
  .describe("Caching of this source's data. Opening a view within ttl reuses the data; after it, stale data shows at once while it refreshes.")

export type Refresh = z.infer<typeof RefreshSchema>

export interface CachePolicy {
  /** Served without refreshing. */
  freshMs: number
  /** Served while refreshing in the background, up to this age; older entries are fetched before answering. */
  staleMs: number
}

export const DEFAULT_TTL = "5m"
export const MAX_STALE_MS = 3_600_000

export function cachePolicy(ttl: string | undefined): CachePolicy {
  const freshMs = ttlMs(ttl ?? DEFAULT_TTL)
  return { freshMs, staleMs: Math.max(freshMs, MAX_STALE_MS) }
}

export type CacheState = "fresh" | "stale" | "expired"

export function cacheState(fetchedAt: number | undefined, now: number, policy: CachePolicy): CacheState {
  if (fetchedAt === undefined) return "expired"
  const age = now - fetchedAt
  return age < policy.freshMs ? "fresh" : age < policy.staleMs ? "stale" : "expired"
}

/** JSON with sorted keys — equal values give equal cache keys whatever the key order. */
export function stableKey(value: unknown): string {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v,
  )
}
