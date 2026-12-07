import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, it, vi } from "vitest"

/**
 * plugins.ts with a BoDash project's bundle (BODASH_EXTENSIONS_PATH): a template that does not fit the
 * catalog switches the extension off with the reason, before anything is registered.
 */
it("switches off a runtime extension whose template does not fit the catalog", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bodash-ext-"))
  fs.writeFileSync(path.join(dir, "bodash.ext.json"), JSON.stringify({ namespace: "acme", sdk: "^1", builtWith: "1.0.0" }))
  const template = { id: "acme-x", title: "X", description: "d", createdBy: "template", cards: [{ id: "summary", widgets: [{ id: "w", block: "no-such-block", source: { connector: "acme.status", resource: "components" } }] }], widgets: [] }
  const manifest = { id: "acme.status", name: "S", description: "", credentials: [], detect: {}, resources: [{ id: "components", title: "C", description: "", entity: "monitor" }], templates: [template] }
  fs.writeFileSync(path.join(dir, "extension.cjs"), `module.exports = { connectors: [{ manifest: ${JSON.stringify(manifest)}, fetch: async () => [] }] }`)
  vi.stubEnv("BODASH_EXTENSIONS_PATH", dir)
  const { extensionReport, connectors } = await import("./plugins")
  expect(extensionReport).toMatchObject([{ namespace: "acme", source: "runtime", status: "disabled", reason: expect.stringMatching(/template "acme-x" of acme\.status does not fit this BoDash: .*no-such-block/) }])
  expect(connectors.get("acme.status")).toBeUndefined()
  fs.rmSync(dir, { recursive: true, force: true })
})
