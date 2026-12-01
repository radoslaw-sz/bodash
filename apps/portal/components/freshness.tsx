import { RefreshWhileWaiting } from "@/components/refresh-while-waiting"
import { timeAgo } from "@bodash/ui-blocks"

/**
 * When the shown data was fetched. Stale data (older than its source's TTL)
 * is being refreshed in the background — re-render until the fresh copy lands.
 */
export function Freshness({ fetchedAt, stale }: { fetchedAt?: number; stale?: boolean }) {
  if (fetchedAt === undefined) return null
  const at = new Date(fetchedAt).toISOString()
  return (
    <span className="shrink-0 text-[10px] leading-none text-muted-foreground tabular-nums" title={`Data fetched ${at}`}>
      {stale ? "refreshing…" : `updated ${timeAgo(at)}`}
      {stale && <RefreshWhileWaiting intervalMs={4000} />}
    </span>
  )
}

/** Oldest fetch time and whether any of the widgets is stale. */
export function freshnessOf(items: { fetchedAt?: number; stale?: boolean }[]) {
  const times = items.map((i) => i.fetchedAt).filter((t): t is number => t !== undefined)
  return { fetchedAt: times.length ? Math.min(...times) : undefined, stale: items.some((i) => i.stale) }
}
