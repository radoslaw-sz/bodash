import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Registry, registerExtensions, type Connector } from "@bodash/core"
import { afterEach, describe, expect, it } from "vitest"
import { loadRuntimeExtensions, runtimeExtensionsDir } from "./extensions-runtime"

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

const project = (manifest: unknown, bundle?: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bodash-ext-"))
  dirs.push(dir)
  fs.writeFileSync(path.join(dir, "bodash.ext.json"), typeof manifest === "string" ? manifest : JSON.stringify(manifest))
  if (bundle !== undefined) fs.writeFileSync(path.join(dir, "extension.cjs"), bundle)
  return dir
}

const CONNECTOR = `module.exports = { connectors: [{ manifest: { id: "acme.status", name: "Status", description: "", credentials: [], detect: {}, resources: [] }, fetch: async () => [] }] }`
const manifest = { namespace: "acme", sdk: "^1", builtWith: "1.0.0" }

describe("loadRuntimeExtensions", () => {
  it("loads the bundle's connectors with the manifest, source, builtWith and a hash", () => {
    const [ext] = loadRuntimeExtensions(project(manifest, CONNECTOR))
    expect(ext).toMatchObject({ manifest: { namespace: "acme", sdk: "^1" }, source: "runtime", builtWith: "1.0.0", blocks: [] })
    expect(ext!.hash).toMatch(/^[0-9a-f]{12}$/)
    expect(ext!.connectors.map((c) => c.manifest.id)).toEqual(["acme.status"])
    expect(ext!.error).toBeUndefined()
  })

  it("and registerExtensions switches it on", () => {
    const connectors = new Registry<Connector>("connector")
    const [r] = registerExtensions(connectors, new Registry("block"), loadRuntimeExtensions(project(manifest, CONNECTOR)), "1.2.0")
    expect(r).toMatchObject({ status: "active", source: "runtime" })
    expect(connectors.get("acme.status")).toBeDefined()
  })

  it("reports, never throws: bad JSON, a missing field, no bundle, a bundle that throws, a non-connector", () => {
    const reports = [
      loadRuntimeExtensions(project("{ nope", CONNECTOR)),
      loadRuntimeExtensions(project({ sdk: "^1" }, CONNECTOR)),
      loadRuntimeExtensions(project(manifest)),
      loadRuntimeExtensions(project(manifest, `throw new Error("boom")`)),
      loadRuntimeExtensions(project(manifest, `module.exports = { connectors: [{ manifest: {} }] }`)),
    ].map((e) => e[0]!.error)
    expect(reports).toEqual([
      expect.stringMatching(/not valid JSON/),
      expect.stringMatching(/"namespace" is missing/),
      expect.stringMatching(/cannot read extension\.cjs/),
      expect.stringMatching(/cannot load extension\.cjs: boom/),
      expect.stringMatching(/connector #1 is not a connector/),
    ])
  })

  it("loads nothing without a directory or a manifest in it", () => {
    expect(loadRuntimeExtensions(undefined)).toEqual([])
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "bodash-ext-"))
    dirs.push(empty)
    expect(loadRuntimeExtensions(empty)).toEqual([])
  })

  it("takes the directory from BODASH_EXTENSIONS_PATH", () => {
    expect(runtimeExtensionsDir({ BODASH_EXTENSIONS_PATH: "/x/ext" })).toBe("/x/ext")
  })
})
