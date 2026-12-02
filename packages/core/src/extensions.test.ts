import { describe, expect, it } from "vitest"
import { disabledExtensionNote, registerExtensions, type LoadedExtension } from "./extensions"
import { defineConnector, type Connector } from "./connector"
import { Registry } from "./registry"

const connector = (id: string): Connector => defineConnector({ manifest: { id, name: id, description: "", credentials: [], detect: {}, resources: [] }, fetch: async () => [] })
const block = (id: string) => ({ manifest: { id } })
const ext = (namespace: string, sdk: string, connectors: Connector[] = [], blocks: { manifest: { id: string } }[] = []): LoadedExtension => ({ manifest: { namespace, sdk }, connectors, blocks })
const fresh = () => ({ connectors: new Registry<Connector>("connector").register(connector("github")), blocks: new Registry<{ manifest: { id: string } }>("block").register(block("table")) })

describe("registerExtensions", () => {
  it("registers a compatible extension under its namespace", () => {
    const { connectors, blocks } = fresh()
    const [r] = registerExtensions(connectors, blocks, [ext("acme", "^1", [connector("acme.jira")], [block("acme.burndown")])], "1.4.0")
    expect(r).toMatchObject({ namespace: "acme", status: "active", connectors: ["acme.jira"], blocks: ["acme.burndown"] })
    expect(connectors.get("acme.jira")).toBeDefined()
    expect(blocks.get("acme.burndown")).toBeDefined()
  })

  it("switches off an extension written for another SDK, and says why", () => {
    const { connectors, blocks } = fresh()
    const [r] = registerExtensions(connectors, blocks, [ext("acme", "^2", [connector("acme.jira")])], "1.4.0")
    expect(r).toMatchObject({ status: "disabled", reason: "written for SDK ^2, this BoDash provides 1.4.0" })
    expect(connectors.get("acme.jira")).toBeUndefined()
  })

  it("switches off one that misnames its ids, leaving nothing registered, and keeps the others", () => {
    const { connectors, blocks } = fresh()
    const reports = registerExtensions(connectors, blocks, [ext("acme", "^1", [connector("acme.ok"), connector("table")], []), ext("zeta", "^1", [connector("zeta.x")])], "1.0.0")
    expect(reports.map((r) => r.status)).toEqual(["disabled", "active"])
    expect(reports[0]!.reason).toMatch(/must be named "acme\.<name>"/)
    expect(connectors.get("acme.ok")).toBeUndefined()
    expect(connectors.get("zeta.x")).toBeDefined()
  })

  it("switches off one that collides with another, and one with a malformed range", () => {
    const { connectors, blocks } = fresh()
    const reports = registerExtensions(connectors, blocks, [ext("acme", "^1", [connector("acme.a")]), ext("acme", "^1", [connector("acme.a")]), ext("bad", "latest")], "1.0.0")
    expect(reports.map((r) => r.status)).toEqual(["active", "disabled", "disabled"])
    expect(reports[1]!.reason).toMatch(/already registered/)
    expect(reports[2]!.reason).toMatch(/invalid "sdk" range/)
  })
})

describe("registerExtensions is all or nothing", () => {
  it("registers neither the connectors nor the blocks when a block collides", () => {
    const { connectors, blocks } = fresh()
    registerExtensions(connectors, blocks, [ext("zeta", "^1", [], [block("zeta.chart")])], "1.0.0")
    const [r] = registerExtensions(connectors, blocks, [ext("acme", "^1", [connector("acme.jira")], [block("zeta.chart")])], "1.0.0")
    expect(r!.status).toBe("disabled")
    expect(connectors.get("acme.jira")).toBeUndefined()
  })
})

describe("disabledExtensionNote", () => {
  it("explains an unknown id that belongs to a switched-off extension", () => {
    const report = [{ namespace: "acme", status: "disabled" as const, sdk: "^2", reason: "written for SDK ^2", connectors: [], blocks: [] }]
    expect(disabledExtensionNote("acme.jira", report)).toBe('extension "acme" is switched off: written for SDK ^2')
    expect(disabledExtensionNote("other.jira", report)).toBeUndefined()
    expect(disabledExtensionNote("github", report)).toBeUndefined()
  })
})
