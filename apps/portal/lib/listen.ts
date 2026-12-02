import { listen } from "@bodash/store-postgres"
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
}

export function startListening(url: string) {
  if (g.__bodashListening) return
  g.__bodashListening = true
  listen(url, { onMessage: drop, onReconnect: drop })
}
