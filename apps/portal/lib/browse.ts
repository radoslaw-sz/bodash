import "server-only"

import type { Catalog, CatalogConnector, ConnectorProposal, DiscoveredConnector, RepoScope, Repository, ViewSpec, ViewSpecInput } from "@devportal/core"
import type { BadgeStatus } from "@/components/status-badge"
import type { TemplateRepo } from "@/components/template-actions"
import {
  findTemplate,
  getDiscovery,
  listRepositories,
  listViews,
  templateInstances,
  templateRepositories,
  viewRequirements,
  type ViewRequirement,
} from "./gateway"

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
  dismissed: boolean
}

export interface TemplateRow {
  template: ViewSpecInput
  /** Repositories where its integrations were found — offered first when adding. */
  repos: TemplateRepo[]
  /** Saved views created from it, with their scope. */
  instances: { id: string; scope?: RepoScope }[]
  requires: ViewRequirement[]
  dismissed: boolean
}

export interface BrowseViewGroup {
  integration: BrowseIntegration
  views: TemplateRow[]
}

export function templateRow(template: ViewSpecInput, ctx: { repos: Repository[]; views: ViewSpec[]; catalog: Catalog; dismissedViews: string[] }): TemplateRow {
  return {
    template,
    repos: templateRepositories(template, ctx.repos).map((r) => ({ id: r.id, name: r.name })),
    instances: templateInstances(template.id, ctx.views).map((v) => ({ id: v.id, scope: v.scope?.repos })),
    requires: viewRequirements(template, ctx.catalog),
    dismissed: ctx.dismissedViews.includes(template.id),
  }
}

const sourcesOf = (c: DiscoveredConnector) => [...new Map(c.usages.map((u) => [u.repoId, { id: u.repoId, name: u.repoName }])).values()]

export async function getBrowseCatalog() {
  const [{ discovery, catalog, scans, dismissed }, views, repos] = await Promise.all([getDiscovery(), listViews(), listRepositories()])
  const rowCtx = { repos, views, catalog, dismissedViews: dismissed.views }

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
    dismissed: c.dismissed,
  }))
  const matchedIds = new Set(matched.map((m) => m.id))
  // Not seen in any repository: connected first, then by name.
  const others: BrowseIntegration[] = catalog.connectors
    .filter((c) => !matchedIds.has(c.id))
    .map((c) => ({ id: c.id, name: c.name, description: c.description, status: c.status, sources: [], connector: c, dismissed: false }))
    .sort((a, b) => Number(b.status === "connected") - Number(a.status === "connected") || a.name.localeCompare(b.name))

  const viewGroups: BrowseViewGroup[] = [...matched, ...others]
    .filter((i) => i.connector?.templates.length)
    .map((integration) => ({
      integration,
      views: integration
        .connector!.templates.map((id) => findTemplate(id))
        .filter((t) => t !== undefined)
        .map((template) => templateRow(template, rowCtx)),
    }))

  return { matched, others, viewGroups, scanned: scans.length > 0, repos }
}
