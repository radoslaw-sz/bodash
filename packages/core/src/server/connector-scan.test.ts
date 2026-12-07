import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { connectorInternalImports, connectorNetworkBypasses, internalImportsIn, usesNetworkDirectly } from "./connector-scan"

describe("connector-scan (no test runner needed)", () => {
  it("finds direct network use in text, ignoring ctx.http and comments", () => {
    expect(usesNetworkDirectly(`const r = await fetch(url)`)).toBe(true)
    expect(usesNetworkDirectly(`const s = new WebSocket(u)`)).toBe(true)
    expect(usesNetworkDirectly(`var https = require("node:https")`)).toBe(true)
    expect(usesNetworkDirectly(`import x from "http2"`)).toBe(true)
    expect(usesNetworkDirectly(`const r = await ctx.http.fetch(url) // fetch(x)`)).toBe(false)
  })

  it("lists internal imports", () => {
    expect(internalImportsIn(`import { a } from "@bodash-app/sdk"\nimport c from "@bodash-app/sdk/testing"\nimport b from "@bodash/core"`)).toEqual(["@bodash/core"])
  })

  it("walks subdirectories when asked (a connector's modules live in connectors/<name>/)", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "scan-"))
    mkdirSync(path.join(dir, "jira"))
    writeFileSync(path.join(dir, "jira.ts"), `export default 1`)
    writeFileSync(path.join(dir, "jira", "live.ts"), `import { x } from "@bodash/core"\nexport const f = () => fetch("u")`)
    writeFileSync(path.join(dir, "jira", "live.test.ts"), `fetch("u")`)
    expect(connectorNetworkBypasses(dir)).toEqual([])
    expect(connectorNetworkBypasses(dir, true)).toEqual(["jira/live.ts"])
    expect(connectorInternalImports(dir, true)).toEqual(["jira/live.ts: @bodash/core"])
  })
})
