import { checkTemplate } from "@bodash/core"
import { describe, expect, it } from "vitest"
import { blockMigrations, connectors, widgetCatalog } from "./plugins"

/**
 * Every view template a registered connector ships (built-in and extensions built into this image) fits
 * the catalog: blocks and props, resources, fields of range / transform / props, cards. A template that
 * does not would show "Widget needs updating" right after a user adds it.
 */
const all = connectors.list().flatMap((c) => (c.manifest.templates ?? []).map((t) => ({ connector: c.manifest.id, id: t.id, template: t })))
const catalog = { ...widgetCatalog, connectors: connectors.list() }

describe("connector templates", () => {
  it("are there to check", () => {
    expect(all.length).toBeGreaterThan(0)
  })

  it("have unique ids across connectors", () => {
    const ids = all.map((t) => t.id)
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  })

  it.each(all.map((t) => [`${t.connector} › ${t.id}`, t.template] as const))("%s fits the catalog", (_, template) => {
    expect(checkTemplate(template, catalog, blockMigrations)).toEqual([])
  })
})
