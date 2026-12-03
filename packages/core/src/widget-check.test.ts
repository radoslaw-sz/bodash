import { describe, expect, it } from "vitest"
import { z } from "zod"
import type { BlockManifest } from "./block"
import { defineConnector } from "./connector"
import { checkTemplate, type WidgetCatalog } from "./widget-check"

const table: BlockManifest = {
  id: "table",
  title: "Table",
  description: "",
  accepts: "any",
  props: z.object({ columns: z.array(z.object({ field: z.string() })) }),
  fieldRefs: (p: { columns: { field: string }[] }) => p.columns.map((c) => c.field),
  examples: [],
} as never

const acme = defineConnector({
  manifest: {
    id: "acme",
    name: "Acme",
    description: "",
    credentials: [],
    detect: {},
    resources: [{ id: "deploys", title: "Deploys", description: "", entity: "deployment" }],
    dimensions: [{ name: "env", label: "Envs", allLabel: "All", description: "", values: [{ id: "prod", name: "Prod" }] }],
  },
  fetch: async () => [],
})

const catalog: WidgetCatalog & { connectors: (typeof acme)[] } = {
  connector: (id) => (id === "acme" ? acme : undefined),
  block: (id) => (id === "table" ? { manifest: table } : undefined),
  connectors: [acme],
}

const widget = (over: Record<string, unknown> = {}) => ({
  id: "w",
  block: "table",
  source: { connector: "acme", resource: "deploys" },
  props: { columns: [{ field: "status" }] },
  ...over,
})
const template = (over: Record<string, unknown> = {}) => ({
  id: "acme-deploys",
  title: "Deploys",
  createdBy: "template",
  widgets: [widget()],
  cards: [{ id: "summary", widgets: [widget()] }],
  ...over,
})

describe("checkTemplate", () => {
  it("accepts a template that fits", () => {
    expect(checkTemplate(template(), catalog)).toEqual([])
  })

  it("reports unknown fields, blocks, resources and transforms per widget", () => {
    const errors = checkTemplate(
      template({
        widgets: [
          widget({ id: "a", props: { columns: [{ field: "nope" }] } }),
          widget({ id: "b", block: "heatmap" }),
          widget({ id: "c", source: { connector: "acme", resource: "builds" } }),
          widget({ id: "d", source: { connector: "acme", resource: "deploys", transform: { where: [{ field: "nope", op: "eq", value: "x" }] } } }),
        ],
      }),
      catalog,
    )
    expect(errors).toEqual([
      expect.stringMatching(/^widget a: props refer to field "nope"/),
      expect.stringMatching(/^widget b: unknown block "heatmap"/),
      expect.stringMatching(/^widget c: connector "acme" has no resource "builds"/),
      expect.stringMatching(/^widget d: source\.transform.*nope/),
    ])
  })

  it("checks the template itself: cards, ids, scope, dimensions, capabilities, sandbox", () => {
    const errors = checkTemplate(
      template({
        createdBy: "ai",
        scope: { repo: ["web"] },
        widgets: [
          widget({ requires: ["deployment:write"] }),
          widget({ source: { connector: "acme", resource: "deploys", scope: { "acme:env": ["staging"], "acme:region": "*", repo: ["web"] } } }),
          widget({ id: "s", block: "sandbox", props: { blockId: "x", version: 1, props: {} } }),
        ],
        cards: [],
      }),
      catalog,
    )
    expect(errors).toEqual([
      expect.stringContaining('createdBy: "ai"'),
      expect.stringContaining("scope: templates have none"),
      expect.stringContaining("cards: none"),
      'widgets: duplicate id "w"',
      'widget w: no connector provides capability "deployment:write"',
      'widget w: source.scope.acme:env: unknown value "staging"',
      "widget w: source.scope.acme:region: unknown dimension",
      "widget w: source.scope.repo: templates do not name repositories",
      expect.stringContaining("widget s: sandbox blocks belong to one BoDash instance"),
    ])
  })
})
