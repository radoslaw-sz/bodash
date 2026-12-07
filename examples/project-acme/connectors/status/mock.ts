import type { Monitor } from "@bodash-app/sdk"

const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3600_000).toISOString()
const m = (id: string, name: string, status: Monitor["status"], hoursAgo: number): Monitor => ({
  id,
  kind: "monitor",
  provider: "acme.status",
  refs: [],
  name,
  type: "http",
  status,
  service: "acme",
  statusSince: at(hoursAgo),
  lastCheckedAt: at(0),
})

/** Until a connection is added: a page with one incident. */
export const components = (): Monitor[] => [
  m("api", "API", "up", 72),
  m("web", "Web app", "up", 72),
  m("payments", "Payments", "degraded", 2),
  m("search", "Search", "up", 30),
]
