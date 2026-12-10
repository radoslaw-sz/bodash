import { listen } from "@bodash/store-postgres"
import { clearMemberCache } from "./auth"
import { clearHttpCache } from "./http"
import { clearAll } from "./source-cache"

/**
 * Cross-instance cache invalidation: a write to a connection sends
 * `pg_notify('bodash', 'connection:<id>')`; every instance listens and drops
 * its caches. LISTEN needs a direct connection (PgBouncer in transaction mode
 * cannot do it): `BODASH_DATABASE_URL_DIRECT`, else the regular URL. After a
 * lost connection the notifications of the gap are gone, so every (re)connect
 * clears the whole cache.
 */
export const ENV_DATABASE_URL_DIRECT = "BODASH_DATABASE_URL_DIRECT"

const g = globalThis as { __bodashListening?: boolean }
const drop = () => {
  clearAll()
  clearHttpCache()
  clearMemberCache()
}
/** A change to one person only invalidates what is known about them; everything else drops the caches. */
const onMessage = (payload: string) => (payload.startsWith("user:") ? clearMemberCache(payload.slice(5)) : drop())

export function startListening(url: string) {
  if (g.__bodashListening) return
  g.__bodashListening = true
  listen(url, { onMessage, onReconnect: drop })
}
