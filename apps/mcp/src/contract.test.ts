import { viewContract } from "@bodash/core"
import { describe, expect, it } from "vitest"
import { buildContract, looseSchema } from "./contract"

const spec = {
  id: "v",
  title: "t",
  scope: { repo: "*" },
  widgets: [
    {
      id: "a",
      block: "chart",
      source: {
        connector: "github",
        resource: "commits",
        range: { last: "30d", field: "timestamp", future: true },
        transform: { groupBy: { field: "timestamp", bucket: "day" }, aggregate: [{ op: "count", as: "commits" }] },
        newSourceField: 1,
      },
      props: { series: [{ field: "commits" }] },
    },
  ],
  cards: [{ id: "summary", widgets: [{ id: "b", block: "stat", props: { label: "x" } }] }],
}

describe("view contract", () => {
  const live = viewContract()
  const remote = { version: "1", schemaHash: live.schemaHash, schemas: live }

  it("keeps fields the schema does not know (nested), never strips them", () => {
    const out = buildContract(remote).viewSpec.parse(spec) as typeof spec
    expect(out.widgets[0]!.source.newSourceField).toBe(1)
    expect(out.widgets[0]!.source.range.future).toBe(true)
    expect(out.cards[0]!.widgets[0]!.props).toEqual({ label: "x" })
  })

  it("update schema has no id", () => {
    const { id: _id, ...rest } = spec
    expect(buildContract(remote).viewSpecUpdate.safeParse(rest).success).toBe(true)
  })

  it("uses the Portal's schema: a field only the Portal knows passes", () => {
    const portalSchema = structuredClone(live.viewSpec) as { properties: Record<string, unknown>; required: string[] }
    portalSchema.properties.owner = { type: "string" }
    portalSchema.required = [...portalSchema.required, "owner"]
    const c = buildContract({ schemaHash: "other", schemas: { ...live, viewSpec: portalSchema } })
    expect(c.viewSpec.safeParse(spec).success).toBe(false) // the Portal requires it now
    expect(c.viewSpec.safeParse({ ...spec, owner: "me" }).success).toBe(true)
    expect(c.warning).toMatch(/built for view schema/)
  })

  it("falls back to the built-in schema with a warning", () => {
    const c = buildContract(undefined)
    expect(c.warning).toMatch(/not reachable/)
    expect(c.viewSpec.safeParse(spec).success).toBe(true)
  })

  it("no warning when the Portal matches", () => {
    expect(buildContract(remote).warning).toBeUndefined()
  })

  it("looseSchema drops additionalProperties:false at every level", () => {
    expect(looseSchema({ type: "object", additionalProperties: false, properties: { a: { type: "object", additionalProperties: false } } })).toEqual({
      type: "object",
      properties: { a: { type: "object" } },
    })
  })
})
