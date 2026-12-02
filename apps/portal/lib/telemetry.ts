import { collectUsage, DEFAULT_TELEMETRY_URL, sendPing, telemetryEnabled, type Db, type UsagePing } from "@bodash/store-postgres"
import { API_VERSION } from "@bodash/core"
import { APP_VERSION } from "./version"

/**
 * The opt-in anonymous ping (docs/TELEMETRY.md): once a day, counts only,
 * and only with BODASH_TELEMETRY=1. Setup shows exactly what was sent (or
 * would be). Nothing is sent from a deployment that never opted in.
 */
const DAY_MS = 24 * 3600 * 1000
const FIRST_DELAY_MS = 60_000

export interface PingState {
  enabled: boolean
  /** The last ping that was attempted (`ok` false = the server was unreachable; retried the next day). */
  last?: { at: string; ok: boolean; payload: UsagePing }
}

const g = globalThis as { __bodashPing?: PingState["last"]; __bodashPingTimer?: boolean }

export const pingUrl = () => process.env.BODASH_TELEMETRY_URL ?? DEFAULT_TELEMETRY_URL

export const currentUsage = (db: Db) => collectUsage(db, { version: APP_VERSION, apiVersion: API_VERSION })

export const pingState = (): PingState => ({ enabled: telemetryEnabled(), last: g.__bodashPing })

export function startTelemetry(db: Db) {
  if (!telemetryEnabled() || g.__bodashPingTimer) return
  g.__bodashPingTimer = true
  const tick = async () => {
    try {
      const payload = await currentUsage(db)
      g.__bodashPing = { at: new Date().toISOString(), ok: await sendPing(payload, pingUrl()), payload }
    } catch {
      /* the database is busy or gone: tomorrow */
    }
  }
  setTimeout(tick, FIRST_DELAY_MS).unref()
  setInterval(tick, DAY_MS).unref()
}
