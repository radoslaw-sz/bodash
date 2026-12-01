import { describe, expect, it } from "vitest"
import { enrichPullRequests, fetchPullRequests, ghList, type GithubCtx } from "./live"

/** Fake GitHub: `pages` served in order, each with a Link to the next; records the URLs requested. */
function fakeHttp(pages: unknown[][]) {
  const urls: string[] = []
  const http = async (input: string | URL) => {
    const url = new URL(String(input))
    urls.push(url.toString())
    const n = Number(url.searchParams.get("page") ?? 1)
    const next = n < pages.length ? new URL(url) : undefined
    next?.searchParams.set("page", String(n + 1))
    return new Response(JSON.stringify(pages[n - 1] ?? []), { status: 200, headers: next ? { link: `<${next}>; rel="next"` } : {} })
  }
  return { http, urls }
}

const ctx = (http: GithubCtx["http"], extra: Partial<GithubCtx> = {}): GithubCtx => ({ token: "t", repo: "o/r", http, ...extra })

describe("ghList", () => {
  it("reads one page unless asked for all", async () => {
    const { http, urls } = fakeHttp([[1, 2], [3]])
    expect(await ghList<number[], number>(ctx(http), "/x", {}, (b) => b)).toEqual({ items: [1, 2], more: true })
    expect(urls).toHaveLength(1)
    expect(new URL(urls[0]!).searchParams.get("per_page")).toBe("30")
  })
  it("follows Link pages and stops at the range edge", async () => {
    const { http, urls } = fakeHttp([[1, 2], [3, 4], [5, 6]])
    const out = await ghList<number[], number>(ctx(http, { all: true }), "/x", {}, (b) => b, (n) => n >= 3)
    expect(out).toEqual({ items: [1, 2, 3, 4], more: false })
    expect(urls).toHaveLength(2)
  })
  it("reports more when the page cap is hit", async () => {
    const { http } = fakeHttp(Array.from({ length: 12 }, (_, i) => [i]))
    const out = await ghList<number[], number>(ctx(http, { all: true }), "/x", {}, (b) => b)
    expect(out.items).toHaveLength(10)
    expect(out.more).toBe(true)
  })
})

describe("fetchPullRequests", () => {
  const pr = (n: number, created: string) => ({
    number: n, title: `PR ${n}`, html_url: "", state: "open", merged_at: null, user: { login: "a" },
    head: { ref: "b", sha: "abcdef1234" }, created_at: created, updated_at: created,
  })
  it("pages oldest-first and stops past `until`", async () => {
    const { http, urls } = fakeHttp([[pr(1, "2026-01-01T00:00:00Z"), pr(2, "2026-02-01T00:00:00Z")], [pr(3, "2026-12-01T00:00:00Z")], [pr(4, "2026-12-02T00:00:00Z")]])
    const out = await fetchPullRequests(ctx(http, { all: true, order: "asc", range: { field: "createdAt", until: "2026-11-27T00:00:00Z" }, limit: 0 }), "open")
    const first = new URL(urls[0]!).searchParams
    expect([first.get("sort"), first.get("direction")]).toEqual(["created", "asc"])
    expect(urls).toHaveLength(2)
    expect(out.data.map((p) => (p as { number: number }).number)).toEqual([1, 2, 3])
    expect(out.truncated).toBe(false)
  })
})

describe("enrichPullRequests", () => {
  it("fetches checks only for open / draft PRs with a head SHA", async () => {
    const urls: string[] = []
    const http = async (input: string | URL) => {
      urls.push(String(input))
      return new Response(JSON.stringify({ total_count: 1, check_runs: [{ status: "completed", conclusion: "failure" }] }))
    }
    const base = { kind: "pull-request" as const, provider: "github", refs: [], title: "t", author: "a", repo: "o/r", branch: "b", createdAt: "", updatedAt: "" }
    const out = await enrichPullRequests({ token: "t", http }, [
      { ...base, id: "1", number: 1, state: "open", headSha: "aaa" },
      { ...base, id: "2", number: 2, state: "merged", headSha: "bbb" },
      { ...base, id: "3", number: 3, state: "draft" },
    ])
    expect(out.map((p) => p.checks)).toEqual(["failing", undefined, undefined])
    expect(urls).toEqual(["https://api.github.com/repos/o/r/commits/aaa/check-runs?per_page=100"])
  })
})

describe("requestedReviewers", () => {
  it("counts pending requests to people and teams", async () => {
    const pull = { number: 7, title: "t", html_url: "", state: "open", merged_at: null, user: { login: "a" }, head: { ref: "b", sha: "abc" }, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z" }
    const http = async () => new Response(JSON.stringify([{ ...pull, requested_reviewers: [{ login: "x" }, { login: "y" }], requested_teams: [{ slug: "core" }] }, { ...pull, number: 8 }]))
    const out = await fetchPullRequests({ token: "t", repo: "o/r", http })
    expect(out.data.map((p) => (p as { requestedReviewers?: number }).requestedReviewers)).toEqual([3, 0])
  })
})
