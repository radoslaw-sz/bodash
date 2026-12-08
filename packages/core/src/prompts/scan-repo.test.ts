import { describe, expect, it } from "vitest"
import { buildCatalog } from "../catalog"
import type { Discovery } from "../discovery"
import { getPrompt, type PromptContext } from "./index"

const ctx = (discovery: Discovery): PromptContext => ({
  catalog: buildCatalog([], [], () => "not-connected"),
  scans: [],
  discovery,
  repositories: [],
  dismissedViews: [],
  portalUrl: "http://localhost:3000",
  args: {},
})
const render = (d: Discovery) => getPrompt("scan-repo")!.render(ctx(d))
const usage = (repoId: string, identifiers: Record<string, string>) => ({ repoId, repoName: repoId, confidence: "high" as const, evidence: [], appPaths: [], identifiers })

describe("scan-repo prompt", () => {
  it("names the proposals of other repositories, so the same service keeps one id and its identifier keys", () => {
    const text = render({
      repos: [],
      connectors: [
        { id: "hetzner", name: "Hetzner Cloud", category: "cloud", status: "proposed", confidence: "high", dismissed: false, usages: [usage("a", { project: "p" }), usage("b", { project: "q", location: "fsn1" })] },
        { id: "stripe", name: "Stripe", category: "other", status: "unsupported", confidence: "low", dismissed: false, usages: [usage("a", {})] },
      ],
    })
    expect(text).toContain("## Already proposed in other repositories")
    expect(text).toContain('"id": "hetzner"')
    expect(text).toMatch(/"identifiers": \[\s*"project",\s*"location"\s*\]/)
    expect(text).not.toContain('"id": "stripe"')
  })

  it("has no such section on the first scan", () => {
    expect(render({ repos: [], connectors: [] })).not.toContain("Already proposed")
  })
})
