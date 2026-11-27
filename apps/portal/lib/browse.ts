import "server-only"

import type { CatalogConnector, ConnectorProposal, DiscoveredConnector, ViewSpecInput } from "@devportal/core"
import type { BadgeStatus } from "@/components/status-badge"
import { findTemplate, getDiscovery, listViews } from "./gateway"

/**
 * Browse catalogs: every integration / view template the Portal knows about,
 * ranked by how well it matches the scanned repositories. Pure aggregation of
 * discovery — no inference.
 */

export type Confidence = "high" | "medium" | "low"

export interface BrowseIntegration {
  id: string
  name: string
  description?: string
  category?: string
  status: BadgeStatus
  /** Set when at least one scanned repository uses it. */
  confidence?: Confidence
  sources: { id: string; name: string }[]
  connector?: CatalogConnector
  proposal?: ConnectorProposal
}

export interface BrowseViewGroup {
  integration: BrowseIntegration
  views: { template: ViewSpecInput; added: boolean }[]
}

const sourcesOf = (c: DiscoveredConnector) => [...new Map(c.usages.map((u) => [u.repoId, { id: u.repoId, name: u.repoName }])).values()]

export async function getBrowseCatalog() {
  const [{ discovery, catalog, scans }, views] = await Promise.all([getDiscovery(), listViews()])
  const added = new Set(views.map((v) => v.id))

  // Matched: discovery order (connected → available → proposed → unsupported, then confidence).
  const matched: BrowseIntegration[] = discovery.connectors.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.connector?.description ?? c.proposal?.description,
    category: c.category,
    status: c.status,
    confidence: c.confidence,
    sources: sourcesOf(c),
    connector: c.connector,
    proposal: c.proposal,
  }))
  const matchedIds = new Set(matched.map((m) => m.id))
  // Not seen in any repository: connected first, then by name.
  const others: BrowseIntegration[] = catalog.connectors
    .filter((c) => !matchedIds.has(c.id))
    .map((c) => ({ id: c.id, name: c.name, description: c.description, status: c.status, sources: [], connector: c }))
    .sort((a, b) => Number(b.status === "connected") - Number(a.status === "connected") || a.name.localeCompare(b.name))

  const viewGroups: BrowseViewGroup[] = [...matched, ...others]
    .filter((i) => i.connector?.templates.length)
    .map((integration) => ({
      integration,
      views: integration
        .connector!.templates.map((id) => findTemplate(id))
        .filter((t) => t !== undefined)
        .map((template) => ({ template, added: added.has(template.id) })),
    }))

  return { matched, others, viewGroups, scanned: scans.length > 0 }
}
