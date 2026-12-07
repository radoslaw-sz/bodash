import type { FetchContext, Monitor } from "@bodash-app/sdk"

interface Component {
  id: string
  name: string
  status: "operational" | "degraded_performance" | "partial_outage" | "major_outage" | "under_maintenance"
  updated_at: string
  group_id?: string | null
}

const STATUS: Record<Component["status"], Monitor["status"]> = {
  operational: "up",
  degraded_performance: "degraded",
  partial_outage: "degraded",
  major_outage: "down",
  under_maintenance: "paused",
}

/** GET <page>/api/v2/components.json through ctx.http (cache, rate limit, budget and the SSRF guard come with it). */
export async function fetchComponents(page: string, http: NonNullable<FetchContext["http"]>): Promise<Monitor[]> {
  const base = page.replace(/\/+$/, "")
  const res = await http(`${base}/api/v2/components.json`)
  if (!res.ok) throw new Error(`status page: HTTP ${res.status}`)
  const body = (await res.json()) as { components?: Component[] }
  return (body.components ?? []).filter((c) => !c.group_id || c.group_id === null).map((c) => toMonitor(c, base))
}

export const toMonitor = (c: Component, base: string): Monitor => ({
  id: c.id,
  kind: "monitor",
  provider: "acme.status",
  url: base,
  refs: [],
  name: c.name,
  type: "http",
  status: STATUS[c.status] ?? "pending",
  statusSince: c.updated_at,
  lastCheckedAt: c.updated_at,
})
