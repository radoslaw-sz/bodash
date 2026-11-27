import type { Catalog, CatalogConnector } from "./catalog"
import type { ConnectorProposal, Evidence, IntegrationCategory, ScanResult } from "./scan"

/**
 * Discovery = all scans (one per repo) merged per connector. Pure function,
 * no AI: the Portal only aggregates what agents reported.
 */

export type DiscoveryStatus = "connected" | "available" | "proposed" | "unsupported"

export interface DiscoveryUsage {
  repoId: string
  repoName: string
  confidence: "high" | "medium" | "low"
  evidence: Evidence[]
  appPaths: string[]
  identifiers: Record<string, string>
}

export interface DiscoveredConnector {
  id: string
  name: string
  category: IntegrationCategory
  status: DiscoveryStatus
  /** Highest confidence across repos. */
  confidence: "high" | "medium" | "low"
  usages: DiscoveryUsage[]
  /** Present when the connector exists in the Portal. */
  connector?: CatalogConnector
  /** Present when the connector does not exist yet (latest proposal wins). */
  proposal?: ConnectorProposal
  /** Hidden by the user — kept out of suggestions until restored. */
  dismissed: boolean
}

export interface Discovery {
  repos: { id: string; name: string; scannedAt?: string; apps: number; integrations: number }[]
  connectors: DiscoveredConnector[]
}

const RANK = { high: 3, medium: 2, low: 1 } as const
const STATUS_ORDER: Record<DiscoveryStatus, number> = { connected: 0, available: 1, proposed: 2, unsupported: 3 }

export function buildDiscovery(scans: ScanResult[], catalog: Pick<Catalog, "connectors">, dismissed: Iterable<string> = []): Discovery {
  const hidden = new Set(dismissed)
  const byId = new Map(catalog.connectors.map((c) => [c.id, c]))
  // Oldest first, so later scans overwrite proposals.
  const sorted = [...scans].sort((a, b) => (a.scannedAt ?? "").localeCompare(b.scannedAt ?? ""))
  const out = new Map<string, DiscoveredConnector>()

  for (const scan of sorted) {
    const proposals = new Map(scan.proposals.map((p) => [p.id, p]))
    for (const integ of scan.integrations) {
      const existing = byId.get(integ.connector)
      const entry =
        out.get(integ.connector) ??
        ({
          id: integ.connector,
          name: existing?.name ?? integ.connector,
          category: integ.category,
          status: "unsupported",
          confidence: integ.confidence,
          usages: [],
          connector: existing,
          dismissed: hidden.has(integ.connector),
        } satisfies DiscoveredConnector)
      if (RANK[integ.confidence] > RANK[entry.confidence]) entry.confidence = integ.confidence
      entry.usages.push({
        repoId: scan.repo.id,
        repoName: scan.repo.name,
        confidence: integ.confidence,
        evidence: integ.evidence,
        appPaths: integ.appPaths ?? [],
        identifiers: integ.identifiers ?? {},
      })
      const proposal = proposals.get(integ.connector)
      if (!existing && proposal) {
        entry.proposal = proposal
        entry.name = proposal.name
        entry.category = proposal.category
      }
      out.set(integ.connector, entry)
    }
  }

  for (const entry of out.values()) {
    entry.status = entry.connector
      ? entry.connector.status === "connected"
        ? "connected"
        : "available"
      : entry.proposal
        ? "proposed"
        : "unsupported"
  }

  return {
    repos: sorted
      .reverse()
      .map((s) => ({ id: s.repo.id, name: s.repo.name, scannedAt: s.scannedAt, apps: s.apps.length, integrations: s.integrations.length })),
    connectors: [...out.values()].sort(
      (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || RANK[b.confidence] - RANK[a.confidence] || a.id.localeCompare(b.id),
    ),
  }
}

/** Short summary returned to the agent right after a scan is submitted. */
export function summarizeScan(scan: ScanResult, discovery: Discovery) {
  const ids = new Set(scan.integrations.map((i) => i.connector))
  const pick = (status: DiscoveryStatus) => discovery.connectors.filter((c) => ids.has(c.id) && c.status === status).map((c) => c.id)
  return {
    repo: scan.repo.id,
    connected: pick("connected"),
    available: pick("available"),
    proposed: pick("proposed"),
    unsupported: pick("unsupported"),
  }
}

/** Response of POST /api/scan (and the MCP tool submit_scan_result). */
export type SubmitScanResponse =
  | { ok: true; summary: ReturnType<typeof summarizeScan>; warnings: string[]; onboardingUrl: string; next: string[] }
  | { ok: false; errors: string[] }
