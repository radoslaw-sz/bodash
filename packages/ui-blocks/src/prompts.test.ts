import { buildCatalog, getPrompt, type PromptContext } from "@bodash/core"
import { describe, expect, it } from "vitest"
import { builtinBlocks } from "./registry.gen"

/** Saved sandbox blocks — the prompts list up to 10 (create-view) / 15 (build-sandbox-block). */
const sandboxBlocks = Array.from({ length: 20 }, (_, i) => ({
  id: `custom-block-${i}`,
  version: 3,
  title: `Custom block ${i}`,
  description: "A custom view written by AI: ".padEnd(300, "x"),
  code: "",
  props: { type: "object", properties: { timeField: { type: "string" }, title: { type: "string" } } },
  inputs: { main: { shapes: ["list" as const] }, deploys: { shapes: ["list" as const] } },
  fieldRefs: ["timeField"],
  examples: [{ name: "e", props: { timeField: "timestamp" }, inputs: {} }],
  author: { kind: "ai" as const },
  createdAt: `2026-11-${String(10 + i).padStart(2, "0")}T00:00:00Z`,
  sha256: "x",
}))

/** Prompts rendered with the real block catalog (connectors add ~2 KB). */
const ctx = (args: Record<string, string> = {}): PromptContext => ({
  catalog: buildCatalog([], builtinBlocks.map((b) => b.manifest), () => "not-connected", sandboxBlocks),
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
    expect(text).toContain("build-sandbox-block")
    expect(text).toContain("`custom-block-19` v3") // newest sandbox blocks are listed
  })
  it("create-view leaves promoted sandbox blocks out (their catalog block is listed instead)", () => {
    const catalog = buildCatalog([], builtinBlocks.map((b) => b.manifest), () => "not-connected", sandboxBlocks, (id) => (id === "custom-block-19" ? "custom-19" : undefined))
    expect(catalog.sandboxBlocks.find((b) => b.id === "custom-block-19")?.promotedTo).toBe("custom-19")
    const text = getPrompt("create-view")!.render({ ...ctx(), catalog })
    expect(text).not.toContain("`custom-block-19` v3")
    expect(text).toContain("`custom-block-18` v3")
  })
  it("build-sandbox-block stays within 16 KB and names the allowed imports, limits and the widget shape", () => {
    const text = getPrompt("build-sandbox-block")!.render(ctx({ id: "commit-heatmap", purpose: "commits per weekday × hour" }))
    expect(new TextEncoder().encode(text).length).toBeLessThan(16_000)
    expect(text).toContain("`@bodash/ui/components/tooltip`")
    expect(text).toContain('"block": "sandbox"')
    expect(text).toContain('"blockId": "commit-heatmap"')
    expect(text).toContain("90 days")
    expect(text).toContain("export default function CommitHeatmap")
  })
  it("build-block names the file and lists the catalog", () => {
    const text = getPrompt("build-block")!.render(ctx({ id: "heatmap", purpose: "commits per weekday × hour" }))
    expect(new TextEncoder().encode(text).length).toBeLessThan(16_000)
    expect(text).toContain("packages/ui-blocks/src/blocks/heatmap.block.tsx")
    expect(text).toContain("commits per weekday × hour")
    expect(text).toContain('"id": "stat-row"')
    expect(text).toContain("block-rules.js")
    expect(text).not.toContain("promotedFrom")
  })
  it("build-block walks through a promotion when the id is a sandbox block, within 16 KB", () => {
    const text = getPrompt("build-block")!.render(ctx({ id: "custom-block-3" }))
    expect(new TextEncoder().encode(text).length).toBeLessThan(16_000)
    expect(text).toContain("promotion of a sandbox block")
    expect(text).toContain('promotedFrom: { blockId: "custom-block-3", versions: [...] }')
    expect(text).toContain("useInputQuery")
    expect(text).toContain("What this code can do besides rendering")
    expect(text).toContain("Screenshots sandbox vs catalog")
    expect(text).toContain("promotion-shots.mjs custom-block-3")
    expect(text).toContain("/catalog/custom-block-3/promotion")
    expect(text).toContain("same props and rows")
  })
})
