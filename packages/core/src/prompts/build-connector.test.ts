import { describe, expect, it } from "vitest"
import { buildCatalog } from "../catalog"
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
})
