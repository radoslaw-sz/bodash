import { describe, expect, it } from "vitest"
import { buildCatalog } from "../catalog"
import type { CatalogConnector } from "../catalog"
import type { Discovery } from "../discovery"
import { getPrompt, type PromptContext } from "./index"

const ctx = (args: Record<string, string>, discovery: Discovery = { connectors: [] } as never): PromptContext => ({
  catalog: buildCatalog([], [], () => "not-connected"),
  scans: [],
  discovery,
  repositories: [],
  dismissedViews: [],
  portalUrl: "http://localhost:3000",
  args,
})

const render = (c: PromptContext) => getPrompt("build-connector")!.render(c)

describe("build-connector prompt", () => {
  it("asks for an id", () => {
    expect(render(ctx({}))).toMatch(/Pass the id/)
  })

  it("stays within 16 KB and follows the current connector contract", () => {
    const text = render(ctx({ id: "render" }))
    expect(new TextEncoder().encode(text).length).toBeLessThan(16_000)
    expect(text).toContain("packages/connectors/render")
    expect(text).toContain("@bodash/connector-render")
    expect(text).toContain("requested directly")
    // contract: http, paging inside a range, order, per-item requests
    expect(text).toContain("ctx.http")
    expect(text).toContain('ctx.hint.pages === "all"')
    expect(text).toContain("MAX_PAGES")
    expect(text).toContain("ctx.range")
    expect(text).toContain('ctx.order === "asc"')
    expect(text).toContain("resource.enriched")
    expect(text).toContain("QueryBudgetError")
    expect(text).toContain("deployment: `createdAt`")
    // tests are part of the task
    expect(text).toContain("describeConnectorSources")
    expect(text).toContain("src/live.test.ts")
    expect(text).toContain("pnpm --filter @bodash/connector-render test")
    expect(text).toContain("pnpm --filter @bodash/portal test")
    expect(text).not.toContain("Fetch one page per call")
  })

  it("refuses ids that are not connector ids", () => {
    for (const id of ["Jira", "acme.", ".jira", "acme.Jira", "a b"]) expect(render(ctx({ id }))).toMatch(/is not a connector id/)
  })

  it("builds a built-in package for a plain id and points at the extension mode", () => {
    const text = render(ctx({ id: "render" }))
    expect(text).toContain("Mode: **built-in connector**")
    expect(text).toContain("apps/portal/lib/plugins.ts")
    expect(text).toContain("<namespace>.render")
    expect(text).not.toContain("extensions/")
    expect(text).toContain("add the kind to `packages/core/src/entities.ts`")
    expect(text).not.toContain("**declare a kind**")
  })

  it("builds the user's own connector in their BoDash project for a namespaced id, within 16 KB", () => {
    const text = render(ctx({ id: "acme.render" }))
    expect(new TextEncoder().encode(text).length).toBeLessThan(16_000)
    expect(text).toContain("Mode: **extension**")
    expect(text).toContain("**BoDash project**")
    expect(text).toContain("npx @bodash-app/cli new --namespace acme")
    // The project may be elsewhere: the MCP server names it; else the agent asks.
    expect(text).toContain("the BoDash MCP server names it at the end of this prompt")
    expect(text).toContain("ask the user where it is")
    expect(text).toContain('id: "acme.render"')
    expect(text).toContain("`connectors/render.ts`: the connector, `export default defineConnector(...)`")
    expect(text).toContain("connectors/render/live.ts")
    // a kind of its own when none fits, data checked over recordings
    expect(text).toContain("**declare a kind** in `manifest.entities`")
    expect(text).toContain('kind: "acme.<name>"')
    expect(text).toContain("ISO 8601 **with a zone**")
    expect(text).toContain("joined with \", \"")
    expect(text).toContain("describeConnectorData(connector, import.meta.dirname)")
    expect(text).toContain("connectors/render/recordings/<resource>.json")
    expect(text).toContain("`bodash deploy` runs the same check")
    expect(text).not.toContain("**stop** and propose")
    expect(text).toContain("node_modules/@bodash-app/sdk/dist/index.d.ts")
    expect(text).toContain("https://github.com/radoslaw-sz/bodash/tree/main/packages/connectors/vercel/src")
    // Checked in the user's own instance (their repositories), not in the scratch one of `bodash dev`.
    expect(text).toContain("Then `npx bodash deploy` in the project: it puts the connector into the user's **own instance**")
    expect(text).toContain("Do not send the user to `npx bodash dev`")
    expect(text).toContain('a repository whose scan proposed "render" now reads through `acme.render`')
    expect(text).toContain("**refuses**")
    expect(text).toContain("path.dirname(import.meta.dirname)")
    // A checkout still works, in a note.
    expect(text).toContain("BODASH_EXTENSIONS_DIR=extensions/acme pnpm dev:app")
    expect(text).not.toContain("You must be in a bodash checkout")
    expect(text).not.toContain("@bodash/connector-")
    expect(text).not.toContain("transpilePackages")
    expect(text).not.toContain("docker build")
  })

  it("an extension for a service BoDash has built in asks first", () => {
    const c = { ...ctx({ id: "acme.github" }) }
    c.catalog = { ...c.catalog, connectors: [{ id: "github" } as CatalogConnector] }
    expect(render(c)).toMatch(/already has a built-in "github" connector/)
  })

  const withConnectors = (args: Record<string, string>, connectors: unknown[]) => {
    const c = ctx(args)
    c.catalog = { ...c.catalog, connectors: connectors as CatalogConnector[] }
    return c
  }
  const jira = { id: "acme.jira", name: "Jira", status: "connected", resources: [{ id: "issues", entity: "issue", params: [{ key: "project" }] }], credentials: [{ key: "token", secret: true }], capabilities: [], templates: [] }

  it("an existing own connector is extended, additively, in the project", () => {
    const text = render(withConnectors({ id: "acme.jira", need: "sprints with start and end dates" }, [jira]))
    expect(new TextEncoder().encode(text).length).toBeLessThan(16_000)
    expect(text).toContain("extend the \"Jira\" connector")
    expect(text).toContain("sprints with start and end dates")
    expect(text).toContain('"id": "issues"')
    expect(text).toContain("never rename or remove")
    expect(text).toContain("a new field must be optional")
    expect(text).toContain("**BoDash project**")
    expect(text).toContain("npx bodash deploy")
    expect(text).toContain("**declare a kind**")
    expect(text).not.toContain("nothing to build")
  })

  it("an existing built-in connector is extended in the checkout", () => {
    const text = render(withConnectors({ id: "vercel" }, [{ ...jira, id: "vercel", name: "Vercel" }]))
    expect(text).toContain("You must be in a bodash checkout")
    expect(text).toContain("pnpm --filter @bodash/connector-vercel test")
    expect(text).toContain("Not given")
  })

  it("a new connector points at the user's own ones in the namespace", () => {
    const text = render(withConnectors({ id: "acme.jira-sprints" }, [jira]))
    expect(text).toContain("`acme.jira` (Jira)")
    expect(text).toContain("do not build another")
    expect(render(ctx({ id: "acme.render" }))).not.toContain("do not build another")
  })

  it("carries the proposal and usages from discovery", () => {
    const discovery = {
      connectors: [{
        id: "sentry",
        status: "proposed",
        proposal: { id: "sentry", name: "Sentry", description: "Errors", docsUrl: "https://docs.sentry.io/api/" },
        usages: [{ repoId: "web", appPaths: ["apps/web"], identifiers: { org: "acme", project: "web" }, evidence: [{ path: "apps/web/package.json", detail: "@sentry/nextjs" }] }],
      }],
    } as unknown as Discovery
    const text = render(ctx({ id: "sentry" }, discovery))
    expect(text).toContain("(from discovery)")
    expect(text).toContain("https://docs.sentry.io/api/")
    expect(text).toContain('"project": "web"')
    expect(text).toContain("Sentry <status> on <path>")
  })
  it("a namespaced build uses the discovery evidence of the plain id", () => {
    const discovery = {
      connectors: [{ id: "sentry", status: "proposed", proposal: { id: "sentry", name: "Sentry", description: "Errors" }, usages: [{ repoId: "web", appPaths: [], identifiers: { project: "web" }, evidence: [{ path: "package.json" }] }] }],
    } as unknown as Discovery
    const text = render(ctx({ id: "acme.sentry" }, discovery))
    expect(text).toContain("(from discovery)")
    expect(text).toContain('"project": "web"')
    expect(text).toContain('id: "acme.sentry"')
  })
})
