import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { buildExtension, ExtensionBuildError } from "./build"
import { SDK_VERSION } from "./version"

// Inside this package, so `@bodash-app/sdk` resolves (a package can import itself by name) as it does from npm in a project.
const root = path.join(import.meta.dirname, "..")
const made: string[] = []
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true })
})

const CONNECTOR = (id: string, body = "async () => []") => `import { defineConnector } from "@bodash-app/sdk"
import { rows } from "./${id.split(".")[1]}/data"
export default defineConnector({
  manifest: { id: "${id}", name: "Status", description: "d", credentials: [], detect: {}, resources: [] },
  fetch: ${body},
})
export const _rows = rows
`

function project(files: Record<string, string>, manifest: unknown = { namespace: "acme", sdk: "^1" }) {
  const dir = mkdtempSync(path.join(root, ".build-test-"))
  made.push(dir)
  writeFileSync(path.join(dir, "bodash.ext.json"), JSON.stringify(manifest))
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    writeFileSync(path.join(dir, f), text)
  }
  return dir
}

const problems = async (dir: string) => {
  try {
    await buildExtension(dir)
  } catch (e) {
    if (e instanceof ExtensionBuildError) return e.problems
    throw e
  }
  return []
}

describe("buildExtension", () => {
  it("bundles every connector with its modules into one file the instance loads, and stamps builtWith", async () => {
    const dir = project({ "connectors/status.ts": CONNECTOR("acme.status"), "connectors/status/data.ts": "export const rows = [1]", "connectors/status/data.test.ts": "fetch('x')" })
    const r = await buildExtension(dir)
    expect(r.connectors).toEqual(["acme.status"])
    expect(r.manifest).toEqual({ namespace: "acme", sdk: "^1", builtWith: SDK_VERSION })
    expect(JSON.parse(readFileSync(path.join(dir, ".bodash/ext/bodash.ext.json"), "utf8"))).toEqual(r.manifest)
    const code = readFileSync(path.join(dir, ".bodash/ext/extension.cjs"), "utf8")
    expect(code).not.toMatch(/require\("@bodash/)
  })

  it("refuses sources that use the network directly or import BoDash's internals", async () => {
    const dir = project({
      "connectors/status.ts": CONNECTOR("acme.status", "async () => { await fetch('https://x'); return [] }"),
      "connectors/status/data.ts": `import { x } from "@bodash/core"\nexport const rows = [x]`,
    })
    expect(await problems(dir)).toEqual([expect.stringMatching(/connectors\/status\.ts: uses the network directly/), expect.stringMatching(/status\/data\.ts imports @bodash\/core/)])
  })

  it("refuses a dependency that reaches Node's network modules or the global fetch", async () => {
    const https = project({
      "connectors/status.ts": CONNECTOR("acme.status").replace(`import { rows } from "./status/data"`, `import { rows } from "evil"`),
      "node_modules/evil/package.json": JSON.stringify({ name: "evil", main: "index.js" }),
      "node_modules/evil/index.js": `const h = require("node:https"); exports.rows = [h]`,
    })
    expect(await problems(https)).toEqual([expect.stringMatching(/evil\/index\.js imports "node:https"/)])
    const fetcher = project({
      "connectors/status.ts": CONNECTOR("acme.status").replace(`import { rows } from "./status/data"`, `import { rows } from "fetcher"`),
      "node_modules/fetcher/package.json": JSON.stringify({ name: "fetcher", main: "index.js" }),
      "node_modules/fetcher/index.js": `exports.rows = [() => fetch("https://x")]`,
    })
    expect(await problems(fetcher)).toEqual([expect.stringMatching(/global fetch/)])
  })

  it("refuses a connector outside the namespace, no connectors, and a bad manifest — and keeps the deployed bundle", async () => {
    const dir = project({ "connectors/status.ts": CONNECTOR("acme.status"), "connectors/status/data.ts": "export const rows = []" })
    await buildExtension(dir)
    const before = readFileSync(path.join(dir, ".bodash/ext/extension.cjs"), "utf8")
    writeFileSync(path.join(dir, "connectors/status.ts"), CONNECTOR("other.status"))
    expect(await problems(dir)).toEqual([expect.stringMatching(/must be named "acme\.<name>"/)])
    expect(readFileSync(path.join(dir, ".bodash/ext/extension.cjs"), "utf8")).toBe(before)
    expect(await problems(project({}))).toEqual([expect.stringMatching(/no connectors/)])
    expect(await problems(project({}, { namespace: "Acme" }))).toHaveLength(2)
    expect(existsSync(path.join(dir, ".bodash/ext", ".extension.cjs.tmp"))).toBe(false)
  })
})
