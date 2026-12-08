import { randomUUID } from "node:crypto"
import type { Db } from "./db"
import { migrate } from "./migrations"

/**
 * What the opt-in daily ping contains (docs/TELEMETRY.md): counts only. The
 * instance id is random and stored in `settings`. Connection counts are per
 * built-in integration; integrations that carry a namespace (`acme.jira`) are
 * a customer's own and never named.
 */
export interface UsagePing {
  instanceId: string
  version: string
  apiVersion: number
  repositories: number
  views: number
  connections: Record<string, number>
}

export async function instanceId(db: Db): Promise<string> {
  await migrate(db)
  const fresh = JSON.stringify(randomUUID())
  await db.query("insert into settings (key, value) values ('instance-id', $1::jsonb) on conflict (key) do nothing", [fresh])
  const [row] = (await db.query<{ value: string }>("select value from settings where key = 'instance-id'")).rows
  return row!.value
}

export async function collectUsage(db: Db, meta: { version: string; apiVersion: number }): Promise<UsagePing> {
  await migrate(db)
  const count = async (table: string) => Number((await db.query<{ n: string }>(`select count(*) as n from ${table}`)).rows[0]!.n)
  const conns = (await db.query<{ connector: string; n: string }>("select connector, count(*) as n from connections group by connector")).rows
  return {
    instanceId: await instanceId(db),
    ...meta,
    repositories: await count("scans"),
    views: await count("views"),
    connections: Object.fromEntries(conns.filter((c) => !c.connector.includes(".")).map((c) => [c.connector, Number(c.n)])),
  }
}

/** Off unless the variable is exactly "1" (`bodash new` sets it after a yes on a terminal, or --telemetry). Bare compose or Terraform deployments send nothing. */
export const telemetryEnabled = (env: NodeJS.ProcessEnv = process.env) => env.BODASH_TELEMETRY === "1"

export const DEFAULT_TELEMETRY_URL = "https://telemetry.bodash.app/v1/ping"

/** One POST, no retries, never throws: a ping that fails is simply skipped until tomorrow. */
export async function sendPing(ping: UsagePing, url: string = DEFAULT_TELEMETRY_URL, doFetch: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await doFetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ping), signal: AbortSignal.timeout(5000), redirect: "error" })
    return res.ok
  } catch {
    return false
  }
}
