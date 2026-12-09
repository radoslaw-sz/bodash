import { describe, expect, it } from "vitest"
import { buildCatalog, catalogSummary } from "./catalog"
import { defineConnector, type Connector } from "./connector"
import { checkRows, describeInvalid, isIsoDate } from "./entity-check"
import { checkConnectorEntities, registerExtensions } from "./extensions"
import { builtinKind, checkEntityDeclaration, entityKinds, ENTITY_DECLARATION_LIMITS, type EntityKindDeclaration } from "./fields"
import { getPrompt } from "./prompts"
import { Registry } from "./registry"
import { applyTransform, fetchPlan, outputFields, validateSource } from "./transform"
import { checkCatalogWidget, type WidgetCatalog } from "./widget-check"

const USAGE: EntityKindDeclaration = {
  kind: "acme.gemini-usage",
  title: "Gemini usage",
  description: "Token usage and cost of one model on one day",
  timeField: "date",
  fields: [
    { name: "model", type: "string", description: "Model name" },
    { name: "tokens", type: "number", description: "Tokens, input + output" },
    { name: "cost", type: "number", description: "Cost, USD" },
    { name: "tier", type: "enum", values: ["free", "paid"], optional: true },
    { name: "date", type: "date" },
  ],
}

const gemini = (decl: EntityKindDeclaration = USAGE, id = "acme.gemini"): Connector =>
  defineConnector({
    manifest: { id, name: "Gemini", description: "", credentials: [], detect: {}, entities: [decl], resources: [{ id: "usage", title: "Usage", description: "", entity: decl.kind }] },
    fetch: async () => [],
  })

const row = (over: Record<string, unknown> = {}) => ({ kind: "acme.gemini-usage", id: "1", provider: "gemini", model: "pro", tokens: 100, cost: 0.5, date: "2026-12-01", ...over })

describe("checkEntityDeclaration", () => {
  it("accepts a valid declaration", () => expect(checkEntityDeclaration(USAGE, "acme")).toEqual([]))

  it("checks the name: the namespace, and the part after the dot", () => {
    expect(checkEntityDeclaration({ ...USAGE, kind: "other.usage" }, "acme")).toEqual([expect.stringMatching(/must be named "acme\.<name>"/)])
    expect(checkEntityDeclaration({ ...USAGE, kind: "acme.Usage" }, "acme")).toEqual([expect.stringMatching(/must be named/)])
    expect(checkEntityDeclaration({ ...USAGE, kind: "acme." }, "acme")).toEqual([expect.stringMatching(/must be named/)])
  })

  it("checks fields: common ones, duplicates, types, enum values, units, limits", () => {
    const errors = checkEntityDeclaration(
      {
        ...USAGE,
        fields: [
          ...USAGE.fields,
          { name: "id", type: "string" },
          { name: "model", type: "string" },
          { name: "size", type: "bytes" as never },
          { name: "state", type: "enum" },
          { name: "count", type: "number" },
          { name: "bad name", type: "string" },
        ],
      },
      "acme",
    )
    expect(errors).toEqual([
      expect.stringMatching(/field "id": every kind has it already/),
      expect.stringMatching(/field "model": declared twice/),
      expect.stringMatching(/field "size": type must be one of/),
      expect.stringMatching(/field "state": enum fields need values/),
      expect.stringMatching(/field "count": number fields need a description that names the unit/),
      expect.stringMatching(/field "bad name": name must be an identifier/),
    ])
    const many = Array.from({ length: ENTITY_DECLARATION_LIMITS.fields + 1 }, (_, i) => ({ name: `f${i}`, type: "string" as const }))
    expect(checkEntityDeclaration({ ...USAGE, fields: [...many, { name: "date", type: "date" }] }, "acme")).toContainEqual(expect.stringMatching(/at most 30/))
  })

  it("needs a required date timeField", () => {
    expect(checkEntityDeclaration({ ...USAGE, timeField: "nope" }, "acme")).toEqual([expect.stringMatching(/timeField must name one of its fields/)])
    expect(checkEntityDeclaration({ ...USAGE, timeField: "model" }, "acme")).toEqual([expect.stringMatching(/must be a date field/)])
    expect(checkEntityDeclaration({ ...USAGE, fields: USAGE.fields.map((f) => (f.name === "date" ? { ...f, optional: true } : f)) }, "acme")).toEqual([expect.stringMatching(/must not be optional/)])
  })
})

describe("checkConnectorEntities / registerExtensions", () => {
  const ext = (connectors: Connector[]) => ({ manifest: { namespace: "acme", sdk: "^1" }, connectors, blocks: [] })
  const fresh = () => ({ connectors: new Registry<Connector>("connector"), blocks: new Registry<{ manifest: { id: string } }>("block") })

  it("registers an extension that declares a kind and uses it", () => {
    const { connectors, blocks } = fresh()
    const [r] = registerExtensions(connectors, blocks, [ext([gemini()])], "1.0.0")
    expect(r!.status).toBe("active")
    expect(entityKinds(connectors.list()).get("acme.gemini-usage")).toMatchObject({ timeField: "date", declaredBy: "acme.gemini" })
  })

  it("switches off an extension with a bad declaration, a duplicate kind or an unknown one", () => {
    const { connectors, blocks } = fresh()
    const [bad] = registerExtensions(connectors, blocks, [ext([gemini({ ...USAGE, kind: "other.usage" })])], "1.0.0")
    expect(bad).toMatchObject({ status: "disabled", reason: expect.stringMatching(/must be named "acme\.<name>"/) })
    const [dup] = registerExtensions(connectors, blocks, [ext([gemini(), gemini(USAGE, "acme.gemini2")])], "1.0.0")
    expect(dup).toMatchObject({ status: "disabled", reason: expect.stringMatching(/"acme\.gemini-usage" is already declared/) })
    const unknown = defineConnector({ ...gemini(), manifest: { ...gemini().manifest, entities: [] } })
    const [u] = registerExtensions(connectors, blocks, [ext([unknown])], "1.0.0")
    expect(u).toMatchObject({ status: "disabled", reason: expect.stringMatching(/unknown entity kind "acme\.gemini-usage"/) })
  })

  it("lets built-in connectors declare none, and refuses a built-in kind's name", () => {
    expect(checkConnectorEntities([gemini(USAGE, "gemini")], undefined)).toEqual([expect.stringMatching(/built-in connectors declare no entity kinds/), expect.anything()])
    expect(checkEntityDeclaration({ ...USAGE, kind: "deployment" }, "acme")).toContainEqual(expect.stringMatching(/must be named/))
  })
})

describe("transforms and widget checks on a declared kind", () => {
  const kind = entityKinds([gemini()]).get("acme.gemini-usage")!

  it("groups, sums, ranges and sorts by its fields", () => {
    const rows = [row(), row({ id: "2", tokens: 50, date: "2026-12-02" }), row({ id: "3", model: "flash", tokens: 10, date: "2026-12-02" })]
    const t = { groupBy: { field: "model" }, aggregate: [{ op: "sum" as const, field: "tokens", as: "tokens" }] }
    expect(validateSource(kind, { range: { last: "30d" }, transform: t })).toEqual([])
    expect(applyTransform(rows, t, { kind, now: Date.parse("2026-12-09") }).rows).toEqual([{ bucket: "pro", tokens: 150 }, { bucket: "flash", tokens: 10 }])
    expect(applyTransform(rows, undefined, { kind, now: 0, defaultSort: `-${kind.timeField}` }).rows.map((r) => (r as Record<string, unknown>).id)).toEqual(["2", "3", "1"])
    expect(fetchPlan(kind, { range: { last: "7d" } }, Date.parse("2026-12-09T12:00:00Z")).range.field).toBe("date")
    expect(outputFields(kind, undefined).map((f) => f.name)).toEqual(["id", "provider", "url", "model", "tokens", "cost", "tier", "date"])
    expect(validateSource(kind, { transform: { groupBy: { field: "region" } } })).toEqual([expect.stringMatching(/unknown field 'region' on acme\.gemini-usage/)])
  })

  it("checks widgets through the catalog's kinds, with a note for a switched-off extension", () => {
    const widget = { id: "w", block: "table", source: { connector: "acme.gemini", resource: "usage", transform: { sort: "-cost" } } }
    const block = { manifest: { id: "table", title: "", description: "", accepts: "any" as const, shapes: ["list" as const, "series" as const], props: { safeParse: () => ({ success: true, data: {} }) } as never, examples: [] } }
    const catalog: WidgetCatalog = { connector: () => gemini(), block: () => block, entity: (k) => entityKinds([gemini()]).get(k) }
    expect(checkCatalogWidget(widget, catalog)).toEqual([])
    const gone: WidgetCatalog = { ...catalog, entity: () => undefined, note: (id) => (id.startsWith("acme.") ? ' (extension "acme" is switched off: x)' : "") }
    expect(checkCatalogWidget(widget, gone)).toEqual(['source: resource "usage" maps to unknown entity kind "acme.gemini-usage" (extension "acme" is switched off: x)'])
  })
})

describe("checkRows", () => {
  const kind = entityKinds([gemini()]).get("acme.gemini-usage")!

  it("passes records that fit", () => {
    expect(checkRows([row()], kind, "strict")).toEqual({ rows: [row()], unknownEnum: {}, errors: [] })
  })

  it("strict: names every mismatch", () => {
    const { errors } = checkRows(
      [row({ tokens: "100", extra: 1, origin: {} }), row({ id: "2", date: "2026-12-09T10:00:00" }), row({ id: "3", tier: "enterprise", model: null }), { ...row({ id: "4" }), kind: "x" }],
      kind,
      "strict",
    )
    expect(errors).toEqual([
      'record 0 (id "1"): origin is set by BoDash after the fetch — do not return it',
      'record 0 (id "1"): field "tokens" must be a finite number, got "100"',
      'record 0 (id "1"): field "extra" is not declared by acme.gemini-usage — map it onto a declared field or leave it out',
      'record 1 (id "2"): field "date" must be an ISO 8601 date with a zone (e.g. 2026-12-09T10:00:00Z) or a day (2026-12-09), got "2026-12-09T10:00:00"',
      'record 2 (id "3"): field "tier" is one of free, paid, got "enterprise"',
      'record 2 (id "3"): required field "model" is missing',
      'record 3 (id "4"): kind is "x", the resource maps to "acme.gemini-usage"',
    ])
  })

  it("lets the common fields through undeclared, but never origin", () => {
    expect(checkRows([row({ url: "https://x", refs: ["abc"] })], kind, "strict").errors).toEqual([])
    expect(checkRows([row({ origin: { connection: "c", tags: {} } })], kind, "strict").errors).toHaveLength(1)
  })

  it("lenient: drops values of the wrong type, keeps unknown enum values, drops records without id or time", () => {
    const out = checkRows([row({ tokens: "100", extra: 1 }), row({ id: "2", tier: "enterprise" }), row({ id: "", model: "x" }), row({ id: "4", date: "12/09/2026" })], kind, "lenient")
    expect(out.rows).toEqual([row({ tokens: undefined }), row({ id: "2", tier: "enterprise" })].map((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined))))
    expect(out.invalid).toEqual({ records: 2, fields: { tokens: 1, date: 1 } })
    expect(out.unknownEnum).toEqual({ tier: ["enterprise"] })
    expect(out.errors).toEqual([])
    expect(describeInvalid(out.invalid, out.unknownEnum)).toBe(
      'Some data does not match the schema — 2 records dropped (no id or no valid time); tokens: 1 value of the wrong type; date: 1 value of the wrong type; unknown tier values: "enterprise"',
    )
  })

  it("works the same on built-in kinds", () => {
    const kind = builtinKind("deployment")
    const d = { kind: "deployment", id: "d", provider: "vercel", project: "web", environment: "production", status: "ready", createdAt: "2026-12-01T10:00:00.000Z", refs: [] }
    expect(checkRows([d], kind, "strict").errors).toEqual([])
    expect(checkRows([{ ...d, createdAt: 1764583200 }], kind, "lenient").invalid).toEqual({ records: 1, fields: { createdAt: 1 } })
  })

  it("isIsoDate: zone or a day", () => {
    for (const v of ["2026-12-09", "2026-12-09T10:00:00Z", "2026-12-09T10:00Z", "2026-12-09T10:00:00.123+02:00"]) expect(isIsoDate(v), v).toBe(true)
    for (const v of ["2026", "12/09/2026", "2026-12-09T10:00:00", "2026-12-09 10:00:00", "2026-13-40"]) expect(isIsoDate(v), v).toBe(false)
  })
})

describe("catalog and prompts", () => {
  const catalog = buildCatalog([gemini()], [], () => "not-connected")

  it("lists declared kinds: fields, time field, JSON schema", () => {
    expect(catalog.fields["acme.gemini-usage"]!.map((f) => f.name)).toContain("tokens")
    expect(catalog.entityKinds["acme.gemini-usage"]).toEqual({ timeField: "date", title: "Gemini usage", description: USAGE.description, declaredBy: "acme.gemini" })
    expect(catalog.entityKinds.deployment).toEqual({ timeField: "createdAt" })
    expect(JSON.stringify(catalog.schemas.entity)).toContain('"const":"acme.gemini-usage"')
    expect(catalog.connectors[0]!.entities).toEqual(["acme.gemini-usage"])
  })

  it("keeps declared kinds' fields out of the overview and create-view: step two with { kinds }", () => {
    expect(catalogSummary(catalog).fields).not.toHaveProperty("acme.gemini-usage")
    expect(catalogSummary(catalog).entityKinds).toHaveProperty("acme.gemini-usage")
    const render = (args: Record<string, string>) => getPrompt("create-view")!.render({ catalog, scans: [], discovery: { connectors: [] } as never, repositories: [], dismissedViews: [], portalUrl: "http://x", args })
    const text = render({})
    expect(text).toContain("get_prompt('create-view', { kinds: 'acme.gemini-usage' })")
    expect(text).toContain("**acme.gemini-usage** (acme.gemini; range default: `date`) — Token usage and cost")
    expect(text).not.toContain("tokens: number — Tokens")
    const details = render({ kinds: "acme.gemini-usage, nope" })
    expect(details).toContain("- tokens: number — Tokens, input + output")
    expect(details).toContain("range default: `date`")
    expect(details).toContain("Unknown kinds: nope")
    expect(getPrompt("create-view")!.args!.map((a) => a.name)).toEqual(["blocks", "kinds"])
  })

  it("stays within create-view's budget with five maximal declarations", () => {
    const big = (i: number): EntityKindDeclaration => ({
      kind: `acme.kind-${i}`,
      title: "Big",
      description: "x".repeat(160),
      timeField: "f0",
      fields: Array.from({ length: 30 }, (_, k) => ({ name: `f${k}`, type: k === 0 ? ("date" as const) : ("number" as const), description: "d".repeat(160) })),
    })
    const many = buildCatalog([1, 2, 3, 4, 5].map((i) => gemini(big(i), `acme.c${i}`)), [], () => "not-connected")
    const base = buildCatalog([], [], () => "not-connected")
    const size = (c: typeof base) =>
      new TextEncoder().encode(getPrompt("create-view")!.render({ catalog: c, scans: [], discovery: { connectors: [] } as never, repositories: [], dismissedViews: [], portalUrl: "http://x", args: {} })).length
    expect(size(many) - size(base)).toBeLessThan(3_000)
    expect(JSON.stringify(catalogSummary(many)).length - JSON.stringify(catalogSummary(base)).length).toBeLessThan(6_000)
  })
})
