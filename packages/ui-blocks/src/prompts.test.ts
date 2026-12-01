import { buildCatalog, getPrompt, type PromptContext } from "@bodash/core"
import { describe, expect, it } from "vitest"
import { builtinBlocks } from "./registry.gen"

/** Prompts rendered with the real block catalog (connectors add ~2 KB). */
const ctx = (args: Record<string, string> = {}): PromptContext => ({
  catalog: buildCatalog([], builtinBlocks.map((b) => b.manifest), () => "not-connected"),
  scans: [],
  discovery: { connectors: [] } as never,
  repositories: [],
  dismissedViews: [],
  portalUrl: "http://localhost:3000",
  args,
})

describe("prompts with the real block catalog", () => {
  it("create-view stays within its budget and shows block examples", () => {
    const text = getPrompt("create-view")!.render(ctx())
    expect(new TextEncoder().encode(text).length).toBeLessThan(28_000)
    expect(text).toContain("Example props:")
    for (const b of builtinBlocks) expect(text).toContain(`### \`${b.manifest.id}\``)
  })
  it("build-block names the file and lists the catalog", () => {
    const text = getPrompt("build-block")!.render(ctx({ id: "heatmap", purpose: "commits per weekday × hour" }))
    expect(text).toContain("packages/ui-blocks/src/blocks/heatmap.block.tsx")
    expect(text).toContain("commits per weekday × hour")
    expect(text).toContain('"id": "stat-row"')
  })
})
