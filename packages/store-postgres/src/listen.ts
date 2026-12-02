import pg from "pg"
import { NOTIFY_CHANNEL } from "./connections"

/**
 * Listens for the store's notifications (`pg_notify('bodash', 'connection:<id>')`).
 * Needs a direct connection (LISTEN does not work through PgBouncer in
 * transaction mode). Reconnects with backoff; `onReconnect` also runs on the
 * first connect and after every loss — notifications of the gap are gone, so
 * the caller should drop its caches there. Returns a function that stops it.
 */
export function listen(url: string, handlers: { onMessage(payload: string): void; onReconnect(): void }): () => void {
  let stopped = false
  let delay = 1000
  let current: pg.Client | undefined
  const connect = async () => {
    if (stopped) return
    const client = (current = new pg.Client({ connectionString: url }))
    let dead = false
    const retry = () => {
      if (dead) return
      dead = true
      client.removeAllListeners()
      client.on("error", () => {})
      client.end().catch(() => {})
      if (!stopped) setTimeout(connect, delay).unref()
      delay = Math.min(delay * 2, 30_000)
    }
    client.on("error", retry)
    client.on("end", retry)
    client.on("notification", (m) => handlers.onMessage(m.payload ?? ""))
    try {
      await client.connect()
      await client.query(`listen ${NOTIFY_CHANNEL}`)
      delay = 1000
      handlers.onReconnect()
    } catch {
      retry()
    }
  }
  void connect()
  return () => {
    stopped = true
    current?.end().catch(() => {})
  }
}
