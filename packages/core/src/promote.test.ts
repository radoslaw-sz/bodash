import { describe, expect, it } from "vitest"
import { z } from "zod"
import { droppedKeys, migratePromoted, migrateViewInput, strictAccepts, type BlockMigrations } from "./view"

const Props = z.object({ timeField: z.string().default("timestamp"), range: z.enum(["7d", "30d", "90d"]).optional(), series: z.array(z.object({ field: z.string() })).optional() })
const blocks = (known = true): BlockMigrations => ({
  promotions: known ? [{ to: "heatmap", blockId: "commit-heatmap", versions: [4], accepts: strictAccepts(Props) }] : [],
  known: (b) => b !== "heatmap" || known,
})
const src = { connector: "github", resource: "commits" }
const sandbox = (version = 4, props: unknown = { range: "30d" }) => ({ id: "w", block: "sandbox", source: src, props: { blockId: "commit-heatmap", version, props } })

describe("droppedKeys", () => {
  it("lists keys a parse dropped, deep", () => {
    expect(droppedKeys({ a: 1, b: 2 }, { a: 1 })).toEqual(["b"])
    expect(droppedKeys({ s: [{ field: "x", extra: 1 }] }, { s: [{ field: "x" }] })).toEqual(["s[0].extra"])
    expect(droppedKeys({ a: { b: { c: 1 } } }, { a: { b: {} } })).toEqual(["a.b.c"])
  })
  it("ignores added defaults and undefined values", () => {
    expect(droppedKeys({ a: 1, u: undefined }, { a: 1, d: "default" })).toEqual([])
  })
})

describe("strictAccepts", () => {
  const accepts = strictAccepts(Props)
  it("accepts props the schema keeps whole", () => {
    expect(accepts({ range: "30d" })).toBe(true)
    expect(accepts({ series: [{ field: "x" }] })).toBe(true)
  })
  it("refuses invalid props and props a parse would drop", () => {
    expect(accepts({ range: "1y" })).toBe(false)
    expect(accepts({ range: "30d", colour: "red" })).toBe(false)
    expect(accepts({ series: [{ field: "x", colour: "red" }] })).toBe(false)
  })
})

describe("migratePromoted", () => {
  it("moves a promoted sandbox widget to the catalog block, keeping its sources and recording origin", () => {
    expect(migratePromoted(sandbox(), blocks())).toEqual({ id: "w", block: "heatmap", source: src, props: { range: "30d" }, origin: { blockId: "commit-heatmap", version: 4 } })
  })
  it("treats missing sandbox props as {}", () => {
    expect(migratePromoted({ id: "w", block: "sandbox", props: { blockId: "commit-heatmap", version: 4 } }, blocks())).toMatchObject({ block: "heatmap", props: {} })
  })
  it("is idempotent", () => {
    const once = migratePromoted(sandbox(), blocks())
    expect(migratePromoted(once, blocks())).toEqual(once)
    const back = migratePromoted(once, blocks(false))
    expect(migratePromoted(back, blocks(false))).toEqual(back)
  })
  it("leaves versions not promoted and props the block would drop", () => {
    expect(migratePromoted(sandbox(5), blocks())).toEqual(sandbox(5))
    expect(migratePromoted(sandbox(4, { range: "30d", colour: "red" }), blocks())).toEqual(sandbox(4, { range: "30d", colour: "red" }))
  })
  it("moves back to the sandbox block when the catalog block is unknown (revert), exactly as it was", () => {
    expect(migratePromoted(migratePromoted(sandbox(), blocks()), blocks(false))).toEqual(sandbox())
  })
  it("leaves unknown blocks without origin, and known blocks with origin", () => {
    expect(migratePromoted({ id: "w", block: "gone" }, blocks())).toEqual({ id: "w", block: "gone" })
    const promoted = migratePromoted(sandbox(), blocks())
    expect(migratePromoted(promoted, blocks())).toEqual(promoted)
  })
  it("runs inside migrateViewInput, on widgets and cards", () => {
    const view = migrateViewInput({ id: "v", title: "V", widgets: [sandbox()], cards: [{ id: "summary", widgets: [sandbox()] }] }, blocks()) as {
      widgets: { block: string }[]
      cards: { widgets: { block: string }[] }[]
    }
    expect(view.widgets[0]!.block).toBe("heatmap")
    expect(view.cards[0]!.widgets[0]!.block).toBe("heatmap")
  })
})
