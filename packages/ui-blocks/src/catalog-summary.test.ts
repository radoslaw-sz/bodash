import { buildCatalog, catalogSummary } from "@bodash/core"
import { describe, expect, it } from "vitest"
import { builtinBlocks } from "./registry.gen"

/** The real block registry; connectors add ~6 KB of the same shape. */
const catalog = buildCatalog([], builtinBlocks.map((b) => b.manifest), () => "not-connected", [])
const withExtras = { ...catalog, version: "0.1.0", prompts: [{ name: "create-view" }] }
const size = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length

describe("catalogSummary (list_catalog)", () => {
  const summary = catalogSummary(withExtras)

  it("drops the JSON schemas and the blocks' props schemas, keeps what an agent picks from", () => {
    expect(summary).not.toHaveProperty("schemas")
    for (const b of summary.blocks) expect(b).not.toHaveProperty("propsSchema")
    expect(summary.blocks.map((b) => b.id)).toEqual(catalog.blocks.map((b) => b.id))
    for (const b of summary.blocks) expect(b).toMatchObject({ description: expect.any(String), shapes: expect.any(Array) })
    expect(summary.fields.commit!.length).toBeGreaterThan(0)
    expect(summary).toMatchObject({ version: "0.1.0", prompts: [{ name: "create-view" }] })
    expect(summary.details).toContain("get_prompt('create-view', { blocks:")
    expect(summary.details).toContain("create_view")
  })

  it("does not mutate the catalog", () => {
    expect(withExtras.schemas).toBeDefined()
    expect(withExtras.blocks[0]).toHaveProperty("propsSchema")
  })

  it("is a fraction of the full catalog, and stays small as blocks are added (props are step two)", () => {
    expect(size(summary)).toBeLessThan(size(withExtras) / 3)
    expect(size(summary)).toBeLessThan(20_000)
  })
})
