import { MAX_PAGES, QueryBudgetError } from "@bodash-app/sdk"
import { describe, expect, it } from "vitest"
import { projectPathOf } from "./index"
import { checksOf, enrichMergeRequests, environmentOf, fetchCommits, fetchDeployments, fetchMergeRequests, fetchPipelines, nextPage, type GitlabCtx } from "./live"

const NOW = Date.parse("2026-12-03T12:00:00Z")
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString()

interface Call {
  url: URL
  headers: Record<string, string>
}

/** Fake GitLab: `pages` of one endpoint served by `page` (Link header to the next); records every request. */
function fake(pages: unknown[][], opts: { link?: boolean; fail?: (n: number) => Response | undefined } = {}) {
  const calls: Call[] = []
  const http = async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    calls.push({ url, headers: init?.headers as Record<string, string> })
    const failed = opts.fail?.(calls.length)
    if (failed) return failed
    const n = Number(url.searchParams.get("page") ?? 1)
    const more = n < pages.length
    const next = new URL(url)
    next.searchParams.set("page", String(n + 1))
    const headers: Record<string, string> = more ? (opts.link === false ? { "x-next-page": String(n + 1) } : { link: `<${next}>; rel="next"` }) : {}
    return new Response(JSON.stringify(pages[n - 1] ?? []), { headers })
  }
  return { http, calls }
}
const ctx = (http: GitlabCtx["http"], extra: Partial<GitlabCtx> = {}): GitlabCtx => ({ token: "glpat-secret", project: "acme/platform/shop", http, ...extra })
const row = (x: unknown) => x as Record<string, unknown>

describe("requests", () => {
  it("authenticate with PRIVATE-TOKEN and address the project by its URL-encoded path", async () => {
    const { http, calls } = fake([[]])
    await fetchCommits(ctx(http), "main")
    const [c] = calls
    expect(c!.url.origin).toBe("https://gitlab.com")
    expect(c!.url.pathname).toBe("/api/v4/projects/acme%2Fplatform%2Fshop/repository/commits")
    expect(c!.headers["PRIVATE-TOKEN"]).toBe("glpat-secret")
    expect(c!.url.toString()).not.toContain("glpat-secret")
    expect([c!.url.searchParams.get("ref_name"), c!.url.searchParams.get("per_page")]).toEqual(["main", "30"])
  })

  it("honour a self-managed host, with or without a trailing slash or sub-path", async () => {
    const { http, calls } = fake([[], []])
    await fetchCommits(ctx(http, { host: "https://git.acme.dev/" }))
    expect(calls[0]!.url.origin).toBe("https://git.acme.dev")
    expect(calls[0]!.url.pathname.startsWith("/api/v4/projects/")).toBe(true)
  })

  it("fail with the status, path and GitLab's message — never the token — and hint at 404", async () => {
    const { http } = fake([[]], { fail: () => new Response(JSON.stringify({ message: "404 Project Not Found" }), { status: 404 }) })
    const err = (await fetchCommits(ctx(http)).catch((e: Error) => e)) as Error
    expect(err.message).toBe("GitLab 404 on /api/v4/projects/acme/platform/shop/repository/commits: 404 Project Not Found (also what GitLab answers for a project this token cannot read)")
    expect(err.message).not.toContain("glpat-secret")
    const scope = fake([[]], { fail: () => new Response(JSON.stringify({ error: "insufficient_scope", error_description: "The request requires higher privileges." }), { status: 403 }) })
    await expect(fetchCommits(ctx(scope.http))).rejects.toThrow("GitLab 403 on /api/v4/projects/acme/platform/shop/repository/commits: The request requires higher privileges.")
    const object = fake([[]], { fail: () => new Response(JSON.stringify({ message: { title: ["is too long"] } }), { status: 400 }) })
    await expect(fetchCommits(ctx(object.http))).rejects.toThrow('{"title":["is too long"]}')
  })
})

describe("paging", () => {
  const commit = (id: string) => ({ id, title: `t ${id}`, author_name: "A", authored_date: ago(1), web_url: `https://gitlab.com/c/${id}` })

  it("reads one page unless asked for all, and says there is more", async () => {
    const { http, calls } = fake([[commit("aaaaaaa1")], [commit("bbbbbbb2")]])
    const res = await fetchCommits(ctx(http))
    expect(res.data).toHaveLength(1)
    expect(res.truncated).toBe(true)
    expect(calls).toHaveLength(1)
  })

  it("follows Link with `all` in pages of 100, and x-next-page when GitLab sends no Link", async () => {
    for (const link of [true, false]) {
      const { http, calls } = fake([[commit("aaaaaaa1")], [commit("bbbbbbb2")], [commit("ccccccc3")]], { link })
      const res = await fetchCommits(ctx(http, { all: true }))
      expect(res.data).toHaveLength(3)
      expect(res.truncated).toBe(false)
      expect(calls.map((c) => c.url.searchParams.get("page"))).toEqual([null, "2", "3"])
      expect(calls[0]!.url.searchParams.get("per_page")).toBe("100")
    }
  })

  it("stops at MAX_PAGES", async () => {
    const { http, calls } = fake(Array.from({ length: MAX_PAGES + 4 }, (_, i) => [commit(`${i}0000000`)]))
    const res = await fetchCommits(ctx(http, { all: true }))
    expect(calls).toHaveLength(MAX_PAGES)
    expect(res.truncated).toBe(true)
  })

  it("ends with what it read when the request budget runs out, and lets other errors through", async () => {
    const budget = fake([[commit("aaaaaaa1")], [commit("bbbbbbb2")]], { fail: (n) => { if (n === 2) throw new QueryBudgetError("budget"); return undefined } })
    expect(await fetchCommits(ctx(budget.http, { all: true }))).toMatchObject({ truncated: true, data: [{ id: "aaaaaaa1" }] })
    const boom = new Error("network down")
    const down = fake([[commit("aaaaaaa1")], []], { fail: (n) => { if (n === 2) throw boom; return undefined } })
    await expect(fetchCommits(ctx(down.http, { all: true }))).rejects.toBe(boom)
  })

  it("nextPage prefers Link and falls back to x-next-page", () => {
    const url = new URL("https://gitlab.com/api/v4/x?per_page=100")
    expect(nextPage({ headers: new Headers({ link: '<https://gitlab.com/api/v4/x?page=2>; rel="next", <https://gitlab.com/api/v4/x?page=9>; rel="last"' }) }, url)?.searchParams.get("page")).toBe("2")
    expect(nextPage({ headers: new Headers({ "x-next-page": "4" }) }, url)?.href).toBe("https://gitlab.com/api/v4/x?per_page=100&page=4")
    expect(nextPage({ headers: new Headers({ "x-next-page": "" }) }, url)).toBeUndefined()
  })
})

describe("fetchCommits", () => {
  it("maps a commit and pushes the window as second-precision since / until", async () => {
    const { http, calls } = fake([[{ id: "0123456789abcdef", title: "SHOP-12 Fix it", message: "SHOP-12 Fix it\n\nAlso OPS-3", author_name: "Anna", authored_date: ago(2), web_url: "https://gitlab.com/c/1" }]])
    const res = await fetchCommits(ctx(http, { range: { since: "2026-11-26T12:00:00.123Z", until: "2026-12-03T12:00:00.000Z" } }), "main")
    expect(res.data[0]).toEqual({ kind: "commit", id: "0123456789abcdef", provider: "gitlab", sha: "0123456", message: "SHOP-12 Fix it", author: "Anna", repo: "acme/platform/shop", branch: "main", timestamp: ago(2), url: "https://gitlab.com/c/1", refs: ["SHOP-12", "OPS-3"] })
    expect([calls[0]!.url.searchParams.get("since"), calls[0]!.url.searchParams.get("until")]).toEqual(["2026-11-26T12:00:00Z", "2026-12-03T12:00:00Z"])
  })

  it("ignores a window on another field", async () => {
    const { http, calls } = fake([[]])
    await fetchCommits(ctx(http, { range: { field: "other", since: ago(24) } }))
    expect(calls[0]!.url.searchParams.has("since")).toBe(false)
  })
})

describe("fetchMergeRequests", () => {
  const mr = (iid: number, state: string, extra: object = {}) => ({ id: 1000 + iid, iid, title: `SHOP-${iid} change`, state, author: { username: "anna" }, source_branch: "feat/x", sha: "fedcba9876543210", created_at: ago(10), updated_at: ago(1), web_url: `https://gitlab.com/m/${iid}`, ...extra })

  it("maps states: draft is an open MR with draft=true; locked is closed", async () => {
    const { http } = fake([[mr(1, "opened"), mr(2, "opened", { draft: true }), mr(3, "merged"), mr(4, "closed"), mr(5, "locked")]])
    const { data } = await fetchMergeRequests(ctx(http))
    expect(data.map((m) => [m.number, m.state])).toEqual([[1, "open"], [2, "draft"], [3, "merged"], [4, "closed"], [5, "closed"]])
    expect(row(data[0])).toMatchObject({ kind: "pull-request", id: "1001", provider: "gitlab", author: "anna", repo: "acme/platform/shop", branch: "feat/x", headSha: "fedcba9876543210", url: "https://gitlab.com/m/1", refs: ["fedcba9", "SHOP-1"] })
    expect(row(data[0]).checks).toBeUndefined()
  })

  it("asks GitLab for opened / merged / closed / all and filters draft vs open itself", async () => {
    const asked = async (state?: string) => {
      const { http, calls } = fake([[mr(1, "opened"), mr(2, "opened", { draft: true })]])
      const res = await fetchMergeRequests(ctx(http), state)
      return [calls[0]!.url.searchParams.get("state"), res.data.map((m) => m.number)] as const
    }
    expect(await asked()).toEqual(["all", [1, 2]])
    expect(await asked("open")).toEqual(["opened", [1]])
    expect(await asked("draft")).toEqual(["opened", [2]])
    expect((await asked("merged"))[0]).toBe("merged")
    expect((await asked("closed"))[0]).toBe("closed")
    await expect(fetchMergeRequests(ctx(fake([[]]).http), "open|draft")).rejects.toThrow('unknown merge request state "open|draft"')
  })

  it("pushes the window to created_* or updated_* and orders for the planned direction", async () => {
    const run = async (extra: Partial<GitlabCtx>) => {
      const { http, calls } = fake([[]])
      await fetchMergeRequests(ctx(http, extra))
      return Object.fromEntries(calls[0]!.url.searchParams)
    }
    expect(await run({ all: true, range: { since: ago(48), until: ago(1) } })).toMatchObject({ order_by: "created_at", sort: "desc", created_after: ago(48), created_before: ago(1) })
    expect(await run({ all: true, order: "asc", range: { field: "updatedAt", since: ago(48) } })).toMatchObject({ order_by: "updated_at", sort: "asc", updated_after: ago(48) })
    expect(await run({ range: { since: ago(48) } })).toMatchObject({ order_by: "updated_at", sort: "desc" }) // one page = most recently updated
  })
})

describe("merge request checks", () => {
  it("maps the pipeline status of the head commit", () => {
    expect(["success", "failed", "canceled", "running", "pending", "manual", "skipped", undefined].map(checksOf)).toEqual(["passing", "failing", "failing", "pending", "pending", "pending", undefined, undefined])
  })

  it("enrichMergeRequests asks for the newest pipeline of each open or draft MR's head commit — in its own project", async () => {
    const { http, calls } = fake([[{ status: "failed" }]])
    const mr = (n: number, state: string, repo = "acme/shop") => ({ kind: "pull-request", id: String(n), provider: "gitlab", number: n, title: "t", author: "a", state, repo, branch: "b", headSha: `sha${n}`, createdAt: ago(1), updatedAt: ago(1), refs: [] }) as never
    const out = await enrichMergeRequests({ token: "glpat-secret", http }, [mr(1, "open"), mr(2, "merged"), mr(3, "draft", "other/app"), { ...(mr(4, "open") as object), headSha: undefined } as never])
    expect(out.map((m) => m.checks)).toEqual(["failing", undefined, "failing", undefined])
    expect(calls.map((c) => [decodeURIComponent(c.url.pathname), c.url.searchParams.get("sha"), c.url.searchParams.get("per_page")])).toEqual([
      ["/api/v4/projects/acme/shop/pipelines", "sha1", "1"],
      ["/api/v4/projects/other/app/pipelines", "sha3", "1"],
    ])
  })

  it("leaves checks empty when the lookup fails, but lets a budget error through", async () => {
    const mr = { kind: "pull-request", id: "1", provider: "gitlab", number: 1, title: "t", author: "a", state: "open", repo: "a/b", branch: "b", headSha: "s", createdAt: ago(1), updatedAt: ago(1), refs: [] } as never
    const denied = fake([[]], { fail: () => new Response("{}", { status: 403 }) })
    expect((await enrichMergeRequests({ token: "t", http: denied.http }, [mr]))[0]!.checks).toBeUndefined()
    const spent = fake([[]], { fail: () => { throw new QueryBudgetError("budget") } })
    await expect(enrichMergeRequests({ token: "t", http: spent.http }, [mr])).rejects.toBeInstanceOf(QueryBudgetError)
  })
})

describe("fetchPipelines", () => {
  const p = (id: number, status: string, extra: object = {}) => ({ id, iid: id - 100, status, source: "push", ref: "main", sha: "0123456789abcdef", web_url: `https://gitlab.com/p/${id}`, created_at: ago(2), updated_at: new Date(Date.parse(ago(2)) + 125_000).toISOString(), ...extra })

  it("maps statuses; a duration only for finished pipelines", async () => {
    const statuses = ["running", "success", "failed", "canceled", "skipped", "pending", "created", "manual", "scheduled", "canceling", "waiting_for_resource"]
    const { http } = fake([statuses.map((s, i) => p(200 + i, s))])
    const { data } = await fetchPipelines(ctx(http))
    expect(data.map((r) => [r.status, r.durationSec])).toEqual([
      ["in_progress", undefined], ["success", 125], ["failure", 125], ["cancelled", 125], ["cancelled", 125],
      ["queued", undefined], ["queued", undefined], ["queued", undefined], ["queued", undefined], ["in_progress", undefined], ["queued", undefined],
    ])
    expect(row(data[1])).toMatchObject({ kind: "pipeline-run", id: "201", provider: "gitlab", name: "Pipeline #101", branch: "main", commitSha: "0123456", event: "push", startedAt: ago(2), url: "https://gitlab.com/p/201", refs: ["0123456"] })
  })

  it("uses the pipeline's name when it has one", async () => {
    const { http } = fake([[p(1, "success", { name: "Nightly SHOP-9 scan", iid: undefined })]])
    expect(row((await fetchPipelines(ctx(http))).data[0])).toMatchObject({ name: "Nightly SHOP-9 scan", refs: ["0123456", "SHOP-9"] })
    const bare = fake([[p(7, "success", { iid: undefined })]])
    expect((await fetchPipelines(ctx(bare.http))).data[0]!.name).toBe("Pipeline #7")
  })

  it("filters by ref and pushes the window into created_after / created_before", async () => {
    const { http, calls } = fake([[]])
    await fetchPipelines(ctx(http, { all: true, range: { since: ago(72), until: ago(1) } }), "release")
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toMatchObject({ ref: "release", created_after: ago(72), created_before: ago(1), order_by: "id", sort: "desc" })
  })
})

describe("fetchDeployments", () => {
  const d = (id: number, status: string, env: string | null, extra: object = {}) => ({
    id,
    ref: "main",
    sha: "89abcdef01234567",
    status,
    created_at: ago(3),
    user: { username: "marek" },
    environment: env ? { id: 7, name: env } : null,
    deployable: { started_at: ago(3), finished_at: new Date(Date.parse(ago(3)) + 188_000).toISOString(), commit: { title: "SHOP-5 Ship it" } },
    ...extra,
  })

  it("maps a deployment: status, environment, job duration, commit title, link", async () => {
    const { http } = fake([[d(1, "success", "production"), d(2, "running", "staging", { deployable: null }), d(3, "failed", "review/feat-x"), d(4, "created", "dev"), d(5, "blocked", null), d(6, "canceled", "production")]])
    const { data } = await fetchDeployments(ctx(http), {})
    expect(data.map((x) => [x.id, x.status, x.environment])).toEqual([["1", "ready", "production"], ["2", "building", "preview"], ["3", "error", "preview"], ["4", "queued", "development"], ["5", "queued", "preview"], ["6", "canceled", "production"]])
    expect(row(data[0])).toEqual({
      kind: "deployment", id: "1", provider: "gitlab", project: "shop", environment: "production", status: "ready", branch: "main", commitSha: "89abcde",
      commitMessage: "SHOP-5 Ship it", creator: "marek", createdAt: ago(3), durationSec: 188, url: "https://gitlab.com/acme/platform/shop/-/environments/7", refs: ["89abcde", "SHOP-5"],
    })
    expect(row(data[1])).toMatchObject({ commitMessage: undefined, durationSec: undefined })
    expect(row(data[4]).url).toBe("https://gitlab.com/acme/platform/shop/-/environments")
  })

  it("orders by updated_at, filters by environment and status, and only pushes the window's lower bound", async () => {
    const { http, calls } = fake([[]])
    await fetchDeployments(ctx(http, { range: { since: ago(48), until: ago(1) } }), { environment: "production", status: "success" })
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({ order_by: "updated_at", sort: "desc", environment: "production", status: "success", updated_after: ago(48), per_page: "30" })
    await expect(fetchDeployments(ctx(fake([[]]).http), { status: "done" })).rejects.toThrow('unknown deployment status "done"')
  })

  it("environmentOf: only production names are production", () => {
    expect(["production", "prod", "live", "eu/production", "shop-prod", "Production"].map(environmentOf)).toEqual(Array(6).fill("production"))
    expect(["dev", "development", "test", "review/dev-fix"].map(environmentOf)).toEqual(Array(4).fill("development"))
    expect(["staging", "review/feat-x", "qa", "eu-west", "production-like-sandbox"].map(environmentOf).slice(0, 4)).toEqual(Array(4).fill("preview"))
  })
})

describe("projectPathOf", () => {
  it("reads the project path from scan identifiers or the repository id", () => {
    expect(projectPathOf("x", { project: "acme/platform/shop" })).toBe("acme/platform/shop")
    expect(projectPathOf("x", { namespace: "acme/platform", repo: "shop" })).toBe("acme/platform/shop")
    expect(projectPathOf("x", { path: "/acme/shop.git" })).toBe("acme/shop")
    expect(projectPathOf("gitlab.com/acme/platform/shop")).toBe("acme/platform/shop")
    expect(projectPathOf("git.acme.dev/acme/shop.git")).toBe("acme/shop")
    expect(projectPathOf("https://gitlab.com/acme/shop")).toBe("acme/shop")
    expect(projectPathOf("github.com/acme/shop")).toBe("acme/shop") // the binding is per connector: only gitlab's repositories reach it
    expect(projectPathOf("shop")).toBeUndefined()
    expect(projectPathOf("gitlab.com/shop")).toBeUndefined()
  })
})
