import { describe, expect, it } from "vitest"
import { listDeployments, type VercelCtx } from "./live"

/** Fake Vercel: pages of deployments, `pagination.next` = the last item's `created` while more pages exist. */
function fakeHttp(pages: number[][]) {
  const urls: URL[] = []
  const http = async (input: string | URL) => {
    const url = new URL(String(input))
    urls.push(url)
    const until = url.searchParams.get("until")
    const i = until ? pages.findIndex((p) => p[0]! < Number(until)) : 0
    const page = pages[i] ?? []
    const next = i < pages.length - 1 ? page.at(-1)! : null
    return new Response(JSON.stringify({ deployments: page.map((created) => ({ uid: String(created), name: "app", created })), pagination: { count: page.length, next, prev: null } }))
  }
  return { http, urls }
}

const ctx = (http: VercelCtx["http"], extra: Partial<VercelCtx> = {}): VercelCtx => ({ token: "t", http, ...extra })

describe("listDeployments", () => {
  it("reads one page of 50 unless asked for all", async () => {
    const { http, urls } = fakeHttp([[30, 20], [10]])
    expect(await listDeployments(ctx(http), {})).toMatchObject({ more: true })
    expect(urls.map((u) => u.searchParams.get("limit"))).toEqual(["50"])
  })
  it("follows pagination.next as until and pushes the range", async () => {
    const { http, urls } = fakeHttp([[30, 20], [10, 5], [3]])
    const out = await listDeployments(ctx(http, { all: true, range: { field: "createdAt", since: new Date(1).toISOString() } }), { projectId: "p" })
    expect(out.items.map((d) => d.created)).toEqual([30, 20, 10, 5, 3])
    expect(out.more).toBe(false)
    expect(urls.map((u) => u.searchParams.get("until"))).toEqual([null, "20", "5"])
    expect(urls.every((u) => u.searchParams.get("since") === "1" && u.searchParams.get("limit") === "100")).toBe(true)
  })
  it("does not push a range on another field", async () => {
    const { http, urls } = fakeHttp([[30]])
    await listDeployments(ctx(http, { all: true, range: { field: "updatedAt", since: new Date(1).toISOString() } }), {})
    expect(urls[0]!.searchParams.get("since")).toBeNull()
  })
})
