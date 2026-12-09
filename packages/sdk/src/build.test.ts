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

  describe("entity kinds and data", () => {
    const EMAIL = `import { defineConnector, type CustomEntity } from "@bodash-app/sdk"
type Raw = { id: string; to: string[]; subject: string; last_event: string; created_at: string }
const toEmail = (e: Raw): CustomEntity => ({ kind: "acme.email", id: e.id, provider: "resend", to: MAP_TO, subject: e.subject, status: e.last_event, sentAt: new Date(e.created_at.replace(" ", "T") + "Z").toISOString() })
export default defineConnector({
  manifest: {
    id: "acme.resend", name: "Resend", description: "d", credentials: [], detect: {},
    entities: [{ kind: "acme.email", title: "Email", description: "One sent email", timeField: "sentAt", fields: [
      { name: "to", type: "string", description: "Recipients, comma-separated" },
      { name: "subject", type: "string" },
      { name: "status", type: "enum", values: ["sent", "delivered", "bounced"] },
      { name: "sentAt", type: "date" },
    ] }],
    resources: [{ id: "emails", title: "Emails", description: "d", entity: "acme.email" }],
  },
  fetch: async (_r, _p, ctx) => {
    if (ctx.mode === "mock") return [{ kind: "acme.email", id: "m1", provider: "resend", to: "a@example.com", subject: "Hi", status: "sent", sentAt: "2026-12-01T10:00:00Z" }]
    const res = await ctx.http!("https://api.resend.com/emails?limit=100")
    const body = (await res.json()) as { data: Raw[] }
    return body.data.map(toEmail)
  },
})
`
    const RECORDING = (email = "a@example.com") =>
      JSON.stringify({ responses: [{ url: "https://api.resend.com/emails?limit=100", body: { data: [{ id: "e1", to: [email, "b@example.com"], subject: "Welcome", last_event: "delivered", created_at: "2026-12-01 10:00:00.123" }] } }] })

    it("builds a connector that declares a kind and maps a recorded response onto it", async () => {
      const dir = project({ "connectors/resend.ts": EMAIL.replace("MAP_TO", `e.to.join(", ")`), "connectors/resend/recordings/emails.json": RECORDING() })
      const r = await buildExtension(dir)
      expect(r.connectors).toEqual(["acme.resend"])
      expect(r.warnings).toEqual([])
    })

    it("refuses a mapping that does not fit the kind, a missing recording and a bad declaration", async () => {
      const list = project({ "connectors/resend.ts": EMAIL.replace("MAP_TO", "e.to"), "connectors/resend/recordings/emails.json": RECORDING() })
      expect(await problems(list)).toEqual([expect.stringMatching(/resource "emails" \(recording\): record 0 \(id "e1"\): field "to" must be a string, got \["a@example.com","b@example.com"\]/)])
      const none = project({ "connectors/resend.ts": EMAIL.replace("MAP_TO", `e.to.join(", ")`) })
      expect(await problems(none)).toEqual([expect.stringMatching(/resource "emails": no recording: add recordings\/emails\.json/)])
      const outside = project({ "connectors/resend.ts": EMAIL.replace("MAP_TO", `e.to.join(", ")`).replaceAll("acme.email", "other.email"), "connectors/resend/recordings/emails.json": RECORDING() })
      expect(await problems(outside)).toContainEqual(expect.stringMatching(/entity "other\.email": must be named "acme\.<name>"/))
    })

    it("warns about real-looking emails in recordings", async () => {
      const dir = project({ "connectors/resend.ts": EMAIL.replace("MAP_TO", `e.to.join(", ")`), "connectors/resend/recordings/emails.json": RECORDING("jan@firma.pl") })
      const r = await buildExtension(dir)
      expect(r.warnings).toEqual([expect.stringMatching(/connectors\/resend\/recordings\/emails\.json: responses\[0\]\.body\.data\[0\]\.to\[0\] — looks like a real email address \(jan@firma\.pl\)/)])
    })
  })
})
