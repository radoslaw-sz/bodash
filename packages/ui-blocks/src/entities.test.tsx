import { ENTITY_KINDS, EntitySchema, fieldsOf, type Entity } from "@bodash/core"
import { renderToStaticMarkup } from "react-dom/server"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { STATUS_TONE } from "./format"
import { errors, FIXTURE_NOW, monitors } from "./fixtures"
import { builtinBlocks } from "./registry.gen"

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(FIXTURE_NOW)
})
afterAll(() => vi.useRealTimers())

/** Fields whose values are a state shown as a coloured pill. */
const STATE_FIELDS = new Set(["status", "state", "checks", "level"])

describe("entity kinds in the generic blocks", () => {
  it("every state value of every kind has a tone (a new kind or value gets a colour, not a grey pill)", () => {
    const missing = ENTITY_KINDS.flatMap((kind) =>
      fieldsOf(kind)
        .filter((f) => STATE_FIELDS.has(f.name) && f.type === "enum")
        .flatMap((f) => (f.values ?? []).filter((v) => !(v in STATUS_TONE)).map((v) => `${kind}.${f.name}: ${v}`)),
    )
    expect(missing).toEqual([])
  })

  it.each([
    ["error", errors],
    ["monitor", monitors],
  ] as const)("%s fixtures are valid entities and render in a table", (kind, rows) => {
    for (const row of rows) expect(EntitySchema.safeParse(row).error).toBeUndefined()
    const table = builtinBlocks.find((b) => b.manifest.id === "table")!
    const columns = fieldsOf(kind).filter((f) => !["id", "provider", "url"].includes(f.name)).slice(0, 8).map((f) => ({ field: f.name }))
    const props = table.manifest.props.parse({ columns })
    const html = renderToStaticMarkup(<table.Component widget={{ id: "t", block: "table" }} data={rows as unknown as Entity[]} shape="list" rows={rows as unknown as Record<string, unknown>[]} props={props} />)
    expect(html).toContain(kind === "error" ? "TypeError: Cannot read properties" : "Checkout API")
    expect(html).toContain(kind === "error" ? "unresolved" : "down")
  })
})
