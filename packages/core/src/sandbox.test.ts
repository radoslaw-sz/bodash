import { describe, expect, it } from "vitest"
import { authorizeInputQuery, authorizeSandboxQuery, checkQueryRange, resolvePropsPath, SandboxBlockInputSchema, sandboxFieldRefs, widgetSources } from "./sandbox"

const NOW = Date.parse("2026-12-01T12:00:00Z")

describe("sandbox blocks", () => {
  it("resolves props paths", () => {
    const props = { x: "author", series: [{ field: "a" }, { field: "b" }, { field: 3 }], nested: { y: { z: "c" } } }
    expect(resolvePropsPath(props, "x")).toEqual(["author"])
    expect(resolvePropsPath(props, "series[].field")).toEqual(["a", "b"])
    expect(resolvePropsPath(props, "nested.y.z")).toEqual(["c"])
    expect(resolvePropsPath(props, "missing[].field")).toEqual([])
  })
  it("groups field refs by input", () => {
    const refs = sandboxFieldRefs(["x", { input: "deploys", path: "status" }], { x: "author", status: "status" })
    expect(Object.fromEntries(refs)).toEqual({ main: ["author"], deploys: ["status"] })
  })
  it("rejects field refs and examples of undeclared inputs", () => {
    const r = SandboxBlockInputSchema.safeParse({
      id: "g", title: "G", description: "d", code: "x", inputs: { main: { shapes: ["list"] } },
      fieldRefs: [{ input: "deploys", path: "f" }], examples: [{ name: "e", inputs: { other: { rows: [] } } }],
    })
    expect(r.success).toBe(false)
    expect(r.error!.issues.map((i) => i.message).join("\n")).toMatch(/deploys[\s\S]*other/)
  })
  it("orders widget sources: main first", () => {
    const s = { connector: "github", resource: "commits" }
    expect(widgetSources({ source: s, sources: { deploys: s } }).map(([n]) => n)).toEqual(["main", "deploys"])
  })
  it("allows query ranges up to 90 days", () => {
    expect(checkQueryRange({ last: "90d" }, NOW)).toEqual([])
    expect(checkQueryRange({ last: "12w" }, NOW)).toEqual([])
    expect(checkQueryRange({ last: "91d" }, NOW)).not.toEqual([])
    expect(checkQueryRange({ since: "-120d" }, NOW)).not.toEqual([])
    expect(checkQueryRange({ since: "-30d", until: "-10d" }, NOW)).toEqual([])
    expect(checkQueryRange({ since: "2026-01-01", until: "2026-06-01" }, NOW)).not.toEqual([])
    expect(checkQueryRange({ until: "-3d" }, NOW)).not.toEqual([])
  })
})

describe("authorizeSandboxQuery", () => {
  const src = { connector: "github", resource: "commits", range: { last: "30d" } }
  const widget = { id: "w", block: "sandbox", source: src, sources: { deploys: { connector: "vercel", resource: "deployments" } }, props: {} }
  it("lets a widget re-read its own inputs with another range", () => {
    const r = authorizeSandboxQuery(widget, { input: "main", range: { last: "7d" } }, NOW)
    expect(r).toEqual({ source: { ...src, range: { last: "7d" } } })
    expect("source" in authorizeSandboxQuery(widget, { input: "deploys", range: { last: "90d" } }, NOW)).toBe(true)
  })
  it("refuses other inputs, other blocks and ranges over 90 days", () => {
    expect(authorizeSandboxQuery(widget, { input: "secret", range: { last: "7d" } }, NOW)).toMatchObject({ status: 403 })
    expect(authorizeSandboxQuery({ ...widget, block: "table" }, { input: "main", range: { last: "7d" } }, NOW)).toMatchObject({ status: 403 })
    expect(authorizeSandboxQuery(undefined, { input: "main", range: { last: "7d" } }, NOW)).toMatchObject({ status: 403 })
    expect(authorizeSandboxQuery(widget, { input: "main", range: { last: "91d" } }, NOW)).toMatchObject({ status: 422 })
    expect(authorizeSandboxQuery(widget, { input: "main", range: { since: "-120d" } }, NOW)).toMatchObject({ status: 422 })
  })
  it("keeps the widget's range field", () => {
    const w = { ...widget, source: { ...src, range: { last: "30d", field: "updatedAt" } } }
    const r = authorizeSandboxQuery(w, { input: "main", range: { last: "7d", field: "createdAt" } }, NOW)
    expect(r).toMatchObject({ source: { range: { last: "7d", field: "updatedAt" } } })
  })
})

describe("authorizeInputQuery", () => {
  const src = { connector: "github", resource: "commits", range: { last: "30d" } }
  const canQuery = (b: string) => b === "sandbox" || b === "commit-heatmap"
  it("lets a catalog block that queries re-read its own input, with the same limits", () => {
    const widget = { id: "w", block: "commit-heatmap", source: src, props: {} }
    expect(authorizeInputQuery(widget, { input: "main", range: { last: "90d" } }, canQuery, NOW)).toEqual({ source: { ...src, range: { last: "90d" } } })
    expect(authorizeInputQuery(widget, { input: "main", range: { last: "120d" } }, canQuery, NOW)).toMatchObject({ status: 422 })
    expect(authorizeInputQuery(widget, { input: "deploys", range: { last: "7d" } }, canQuery, NOW)).toMatchObject({ status: 403 })
  })
  it("refuses blocks that do not query", () => {
    expect(authorizeInputQuery({ id: "w", block: "table", source: src }, { input: "main", range: { last: "7d" } }, canQuery, NOW)).toMatchObject({ status: 403 })
  })
})
