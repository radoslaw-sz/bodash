import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { connectorInternalImports, connectorNetworkBypasses } from "./connector-checks"

const dir = mkdtempSync(path.join(tmpdir(), "bodash-conn-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const check = (code: string, name = "x.ts") => (writeFileSync(path.join(dir, name), code), connectorNetworkBypasses(dir).includes(name))

describe("connector network check", () => {
  it("accepts ctx.http and a method called fetch", () => {
    expect(check("export default { async fetch(r, p, { http }) { const res = await http('u'); return res.json() } }")).toBe(false)
    expect(check("// fetch(x) is documented here\n/* await fetch(y) */ export const a = 1")).toBe(false)
  })
  it("catches the global fetch and raw sockets", () => {
    expect(check("const r = await fetch('http://x')")).toBe(true)
    expect(check("return fetch(u)")).toBe(true)
    expect(check("const f = globalThis.fetch")).toBe(true)
    expect(check("import https from 'node:https'")).toBe(true)
    expect(check("const net = await import('node:net')")).toBe(true)
    expect(check("new WebSocket('wss://x')")).toBe(true)
  })
})

describe("connector import check", () => {
  it("allows the SDK only", () => {
    const d = mkdtempSync(path.join(tmpdir(), "bodash-imp-"))
    writeFileSync(path.join(d, "a.ts"), 'import { defineConnector } from "@bodash-app/sdk"\nimport x from "@bodash-app/sdk/testing"\nimport z from "zod"')
    writeFileSync(path.join(d, "b.ts"), 'import { store } from "@bodash/core/server"')
    writeFileSync(path.join(d, "b.test.ts"), 'import { y } from "@bodash/core"')
    expect(connectorInternalImports(d)).toEqual(["b.ts: @bodash/core/server"])
    rmSync(d, { recursive: true, force: true })
  })
})
