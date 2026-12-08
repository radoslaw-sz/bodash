import { describe, expect, it } from "vitest"
import { buildDiscovery, resolveScanConnectors } from "./discovery"
import { ScanResultSchema, type ScanResult } from "./scan"
import type { CatalogConnector } from "./catalog"

const scan: ScanResult = ScanResultSchema.parse({
  repo: { id: "github.com/acme/web", name: "acme/web" },
  integrations: [
    { connector: "github", category: "vcs", confidence: "high", evidence: [{ path: "git remote" }], identifiers: { owner: "acme", repo: "web" } },
    { connector: "hetzner", category: "cloud", confidence: "high", evidence: [{ path: "infra/main.tf" }], identifiers: { project: "web-prod" } },
    { connector: "stripe", category: "other", confidence: "medium", evidence: [{ path: "package.json" }] },
  ],
  proposals: ["hetzner", "stripe"].map((id) => ({
    id,
    name: id,
    category: "other",
    description: "…",
    credentials: [],
    resources: [{ id: "x", title: "x", description: "x", entity: "deployment" }],
  })),
})

const ids = (s: ScanResult) => s.integrations.map((i) => i.connector)

describe("resolveScanConnectors", () => {
  it("is the same scan when every id is known or has no build", () => {
    expect(resolveScanConnectors(scan, ["github"])).toBe(scan)
  })

  it("names a proposal by the user's own build of it and drops the proposal", () => {
    const r = resolveScanConnectors(scan, ["github", "acme.hetzner"])
    expect(ids(r)).toEqual(["github", "acme.hetzner", "stripe"])
    expect(r.integrations[1]?.identifiers).toEqual({ project: "web-prod" })
    expect(r.proposals.map((p) => p.id)).toEqual(["stripe"])
  })

  it("leaves a proposal alone when two namespaces built it, or a built-in exists", () => {
    expect(ids(resolveScanConnectors(scan, ["acme.hetzner", "other.hetzner"]))).toContain("hetzner")
    expect(ids(resolveScanConnectors(scan, ["hetzner", "acme.hetzner"]))).toContain("hetzner")
    expect(ids(resolveScanConnectors(scan, ["acme.x.hetzner"]))).toContain("hetzner")
  })

  it("follows a renamed connector", () => {
    expect(ids(resolveScanConnectors(scan, ["gh"], { github: "gh" }))[0]).toBe("gh")
  })

  it("makes discovery show the built proposal as available, for the scanned repository", () => {
    const connector = { id: "acme.hetzner", name: "Hetzner", status: "not-connected" } as CatalogConnector
    const d = buildDiscovery([resolveScanConnectors(scan, ["acme.hetzner"])], { connectors: [connector] })
    const entry = d.connectors.find((c) => c.id === "acme.hetzner")
    expect(entry?.status).toBe("available")
    expect(entry?.usages.map((u) => u.repoId)).toEqual(["github.com/acme/web"])
    expect(d.connectors.some((c) => c.id === "hetzner")).toBe(false)
  })

  it("lets a scan name a namespaced catalog connector", () => {
    const again = { ...scan, integrations: [{ ...scan.integrations[1], connector: "acme.hetzner" }], proposals: [] }
    expect(ScanResultSchema.safeParse(again).success).toBe(true)
  })
})
