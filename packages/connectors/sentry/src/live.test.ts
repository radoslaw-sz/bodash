import { MAX_PAGES, QueryBudgetError } from "@bodash-app/sdk"
import { describe, expect, it } from "vitest"
import { fetchEnvironments, fetchIssues, fetchProjects, issueSearch, listIssues, mapIssue, nextCursor, windowTerms, type ApiIssue, type SentryCtx } from "./live"

const NOW = Date.parse("2026-12-03T12:00:00Z")
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString()

const issue = (n: number, extra: Partial<ApiIssue> = {}): ApiIssue => ({
  id: String(n),
  shortId: `WEB-${n}`,
  title: `TypeError ${n}`,
  culprit: "app/page.tsx",
  permalink: `https://acme.sentry.io/issues/${n}/`,
  level: "error",
  status: "unresolved",
  count: "150",
  userCount: 12,
  firstSeen: hoursAgo(30),
  lastSeen: hoursAgo(2),
  project: { slug: "web", name: "Web" },
  assignedTo: null,
  ...extra,
})

const link = (cursor: string | null) =>
  `<https://sentry.io/api/0/x/?cursor=0:0:1>; rel="previous"; results="false"; cursor="0:0:1", <https://sentry.io/api/0/x/?cursor=${cursor ?? "0:9:0"}>; rel="next"; results="${cursor ? "true" : "false"}"; cursor="${cursor ?? "0:9:0"}"`

/** Fake Sentry: `pages` of issues, the cursor is the page index; records every request. */
function fakeHttp(pages: ApiIssue[][], opts: { failAt?: number; failWith?: unknown } = {}) {
  const urls: URL[] = []
  const headers: (HeadersInit | undefined)[] = []
  const http = async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    urls.push(url)
    headers.push(init?.headers)
    if (opts.failAt === urls.length) throw opts.failWith
    const i = Number(url.searchParams.get("cursor") ?? 0)
    const next = i < pages.length - 1 ? String(i + 1) : null
    return new Response(JSON.stringify(pages[i] ?? []), { headers: { Link: link(next) } })
  }
  return { http, urls, headers }
}

const ctx = (http: SentryCtx["http"], extra: Partial<SentryCtx> = {}): SentryCtx => ({ token: "sntrys_secret", organization: "acme", http, now: NOW, ...extra })

describe("nextCursor", () => {
  it("follows rel=next only while results=true", () => {
    expect(nextCursor(link("0:100:0"))).toBe("0:100:0")
    expect(nextCursor(link(null))).toBeUndefined()
    expect(nextCursor(null)).toBeUndefined()
  })
})

describe("mapIssue", () => {
  it("maps an issue onto the error entity", () => {
    expect(mapIssue(issue(1, { assignedTo: { name: "Marek", email: "m@acme.dev" }, culprit: "" }), "production")).toEqual({
      kind: "error",
      id: "1",
      provider: "sentry",
      title: "TypeError 1",
      culprit: undefined,
      project: "web",
      environment: "production",
      level: "error",
      status: "unresolved",
      events: 150, // the API sends a string
      users: 12,
      assignee: "Marek",
      firstSeen: hoursAgo(30),
      lastSeen: hoursAgo(2),
      url: "https://acme.sentry.io/issues/1/",
      refs: ["WEB-1"],
    })
  })

  it("maps levels and states Sentry has more of", () => {
    const m = (extra: Partial<ApiIssue>) => mapIssue(issue(1, extra))
    expect(m({ level: "debug" }).level).toBe("info")
    expect(m({ level: "fatal" }).level).toBe("fatal")
    expect(m({ status: "ignored" }).status).toBe("ignored") // an archived issue
    expect(m({ status: "resolved" }).status).toBe("resolved")
    expect(m({ status: "unresolved" }).status).toBe("unresolved")
    expect(m({ status: "reprocessing" }).status).toBe("unresolved")
    expect(m({ count: undefined, shortId: undefined, project: undefined }).events).toBe(0)
    expect(m({ shortId: undefined }).refs).toEqual([])
    expect(m({ assignedTo: { email: "m@acme.dev" } }).assignee).toBe("m@acme.dev")
  })
})

describe("issueSearch", () => {
  it("is unresolved by default; a state, `all` and extra terms compose", () => {
    expect(issueSearch({}, {})).toBe("is:unresolved")
    expect(issueSearch({ status: "resolved" }, {})).toBe("is:resolved")
    expect(issueSearch({ status: "ignored" }, {})).toBe("is:archived")
    expect(issueSearch({ status: "all" }, {})).toBe("")
    expect(issueSearch({ query: " level:fatal !release:1.2 " }, {})).toBe("is:unresolved level:fatal !release:1.2")
    expect(() => issueSearch({ status: "open" }, {})).toThrow(/unknown status "open"/)
  })

  it("puts the window into the search on lastSeen, rounding the lower bound outwards", () => {
    expect(windowTerms({ since: hoursAgo(72.5) }, NOW)).toEqual(["lastSeen:-73h"])
    expect(windowTerms({ since: hoursAgo(72), until: hoursAgo(24.5) }, NOW)).toEqual(["lastSeen:-72h", "lastSeen:+24h"])
    expect(windowTerms({ field: "firstSeen", since: hoursAgo(24) }, NOW)).toEqual(["firstSeen:-24h"])
    expect(issueSearch({ status: "all" }, { range: { since: hoursAgo(48) }, now: NOW })).toBe("lastSeen:-48h")
  })

  it("leaves other fields, no range and a future bound alone", () => {
    expect(windowTerms({ field: "assignee", since: hoursAgo(48) }, NOW)).toEqual([])
    expect(windowTerms(undefined, NOW)).toEqual([])
    expect(windowTerms({ since: new Date(NOW + 3_600_000).toISOString() }, NOW)).toEqual([])
    expect(windowTerms({ since: "garbage" }, NOW)).toEqual([])
  })
})

describe("listIssues", () => {
  it("reads one page of 50 unless asked for all, and says there is more", async () => {
    const { http, urls } = fakeHttp([[issue(1)], [issue(2)]])
    const out = await listIssues(ctx(http), { project: "web", environment: "production" })
    expect(out).toMatchObject({ items: [{ id: "1" }], more: true })
    expect(urls).toHaveLength(1)
    const q = urls[0]!.searchParams
    expect(urls[0]!.pathname).toBe("/api/0/organizations/acme/issues/")
    expect([q.get("limit"), q.get("project"), q.get("environment"), q.get("sort"), q.get("query")]).toEqual(["50", "web", "production", "date", "is:unresolved"])
  })

  it("follows the next cursor with pages of 100 and stops at the last page", async () => {
    const { http, urls } = fakeHttp([[issue(1)], [issue(2)], [issue(3)]])
    const out = await listIssues(ctx(http, { all: true }), {})
    expect(out.items.map((i) => i.id)).toEqual(["1", "2", "3"])
    expect(out.more).toBe(false)
    expect(urls.map((u) => u.searchParams.get("cursor"))).toEqual([null, "1", "2"])
    expect(urls.every((u) => u.searchParams.get("limit") === "100")).toBe(true)
  })

  it("stops at MAX_PAGES and reports it", async () => {
    const { http, urls } = fakeHttp(Array.from({ length: MAX_PAGES + 5 }, (_, i) => [issue(i)]))
    const out = await listIssues(ctx(http, { all: true }), {})
    expect(urls).toHaveLength(MAX_PAGES)
    expect(out).toMatchObject({ more: true })
    expect(out.items).toHaveLength(MAX_PAGES)
  })

  it("sends the window and sorts by first seen when the range is on firstSeen", async () => {
    const { http, urls } = fakeHttp([[]])
    await listIssues(ctx(http, { all: true, range: { field: "firstSeen", since: hoursAgo(24) } }), { status: "all" })
    expect([urls[0]!.searchParams.get("query"), urls[0]!.searchParams.get("sort")]).toEqual(["firstSeen:-24h", "new"])
  })

  it("sends an empty query for every state (the API's default is unresolved only)", async () => {
    const { http, urls } = fakeHttp([[]])
    await listIssues(ctx(http), { status: "all" })
    expect(urls[0]!.searchParams.has("query")).toBe(true)
    expect(urls[0]!.searchParams.get("query")).toBe("")
  })

  it("ends paging with what it read when the widget's request budget is used up", async () => {
    const { http } = fakeHttp([[issue(1)], [issue(2)], [issue(3)]], { failAt: 2, failWith: new QueryBudgetError("budget") })
    expect(await listIssues(ctx(http, { all: true }), {})).toMatchObject({ items: [{ id: "1" }], more: true })
  })

  it("lets other errors through, and a failure on the first page too", async () => {
    const boom = new Error("network down")
    await expect(listIssues(ctx(fakeHttp([[issue(1)], [issue(2)]], { failAt: 2, failWith: boom }).http, { all: true }), {})).rejects.toBe(boom)
    await expect(listIssues(ctx(fakeHttp([[]], { failAt: 1, failWith: new QueryBudgetError("budget") }).http), {})).rejects.toBeInstanceOf(QueryBudgetError)
  })
})

describe("requests", () => {
  it("authenticates with the token and honours a region / self-hosted URL", async () => {
    const { http, urls, headers } = fakeHttp([[]])
    await listIssues(ctx(http, { host: "https://de.sentry.io/" }), {})
    expect(urls[0]!.origin).toBe("https://de.sentry.io")
    expect(headers[0]).toEqual({ Authorization: "Bearer sntrys_secret" })
    expect(urls[0]!.toString()).not.toContain("sntrys_secret")
  })

  it("an error names the status, path and Sentry's message — never the token", async () => {
    const http = async () => new Response(JSON.stringify({ detail: "You do not have permission to perform this action." }), { status: 403 })
    const err = await listIssues(ctx(http), {}).catch((e: Error) => e)
    expect((err as Error).message).toBe("Sentry 403 on /api/0/organizations/acme/issues/: You do not have permission to perform this action.")
    expect((err as Error).message).not.toContain("sntrys_secret")
    const odd = async () => new Response(JSON.stringify({ detail: { code: "x" } }), { status: 429, statusText: "Too Many Requests" })
    await expect(listIssues(ctx(odd), {})).rejects.toThrow("Sentry 429 on /api/0/organizations/acme/issues/: Too Many Requests")
  })

  it("escapes the organization slug", async () => {
    const { http, urls } = fakeHttp([[]])
    await listIssues(ctx(http, { organization: "a/b" }), {})
    expect(urls[0]!.pathname).toBe("/api/0/organizations/a%2Fb/issues/")
  })
})

describe("fetchIssues", () => {
  it("maps the items and carries truncated; the filtered environment lands on the entity", async () => {
    const { http } = fakeHttp([[issue(1), issue(2)], [issue(3)]])
    const out = await fetchIssues(ctx(http), { environment: "staging" })
    expect(out.truncated).toBe(true)
    expect((out.data as Record<string, unknown>[]).map((e) => [e.id, e.environment])).toEqual([["1", "staging"], ["2", "staging"]])
  })
})

describe("fetchProjects and fetchEnvironments", () => {
  it("maps projects (slug as name, created date as update) and pages", async () => {
    const urls: URL[] = []
    const http = async (input: string | URL) => {
      const url = new URL(String(input))
      urls.push(url)
      const more = !url.searchParams.has("cursor")
      return new Response(JSON.stringify([{ id: more ? "1" : "2", slug: more ? "web" : "api", name: "X", platform: "node", dateCreated: "2026-01-02T00:00:00Z" }]), { headers: { Link: link(more ? "1" : null) } })
    }
    const out = await fetchProjects(ctx(http, { all: true }))
    expect(urls.map((u) => [u.pathname, u.searchParams.get("per_page")])).toEqual([["/api/0/organizations/acme/projects/", "100"], ["/api/0/organizations/acme/projects/", "100"]])
    expect(out.truncated).toBe(false)
    expect(out.data[0]).toEqual({ kind: "project", id: "1", provider: "sentry", name: "web", framework: "node", updatedAt: "2026-01-02T00:00:00Z", url: "https://sentry.io/organizations/acme/projects/web/", refs: [] })
    expect((out.data as Record<string, unknown>[]).map((p) => p.name)).toEqual(["web", "api"])
  })

  it("lists environment names, sorted", async () => {
    const http = async () => new Response(JSON.stringify([{ id: "2", name: "staging" }, { id: "1", name: "production" }]))
    expect(await fetchEnvironments(ctx(http))).toEqual(["production", "staging"])
  })
})
