import { describe, expect, it } from "vitest"
import { fetchMigrations, fetchProjects, MAX_PROJECTS, versionDate, type ApiProject, type SupabaseCtx } from "./live"

const project = (ref: string, name = ref): ApiProject => ({ id: ref, name, created_at: "2025-01-01T00:00:00Z" })

/** Fake Management API: the given projects, each with two migrations. */
function fakeHttp(projects: ApiProject[]) {
  const paths: string[] = []
  const http: SupabaseCtx["http"] = async (input) => {
    const { pathname } = new URL(String(input))
    paths.push(pathname)
    if (pathname === "/v1/projects") return Response.json(projects)
    const ref = /^\/v1\/projects\/([^/]+)\/database\/migrations$/.exec(pathname)?.[1]
    if (ref) return Response.json([{ version: "20261101090000", name: `${ref}_init` }, { version: "20261118120000", name: null }])
    return new Response("{}", { status: 404 })
  }
  return { http, paths }
}

describe("versionDate", () => {
  it("reads the timestamp prefix of a migration version", () => {
    expect(versionDate("20261118120000")).toBe("2026-11-18T12:00:00.000Z")
    expect(versionDate("20261118120000_extra")).toBe("2026-11-18T12:00:00.000Z")
    expect(versionDate("0001")).toBeUndefined()
  })
})

describe("fetchMigrations", () => {
  it("reads the project in scope by ref or name, newest first", async () => {
    const { http, paths } = fakeHttp([project("aaa", "web"), project("bbb", "staging")])
    const byName = await fetchMigrations({ token: "t", http }, "web")
    expect(byName.data.map((m) => [m.project, m.commitMessage, m.createdAt])).toEqual([
      ["web", "20261118120000", "2026-11-18T12:00:00.000Z"],
      ["web", "aaa_init", "2026-11-01T09:00:00.000Z"],
    ])
    expect(paths).toEqual(["/v1/projects", "/v1/projects/aaa/database/migrations"])
    expect((await fetchMigrations({ token: "t", http }, "bbb")).data).toHaveLength(2)
  })
  it("reads every project without a scope, capped", async () => {
    const many = Array.from({ length: MAX_PROJECTS + 2 }, (_, i) => project(`p${i}`))
    const { http } = fakeHttp(many)
    const out = await fetchMigrations({ token: "t", http })
    expect(out.data).toHaveLength(MAX_PROJECTS * 2)
    expect(out.truncated).toBe(true)
  })
  it("surfaces API errors", async () => {
    const http: SupabaseCtx["http"] = async () => Response.json({ message: "Unauthorized" }, { status: 401 })
    await expect(fetchProjects({ token: "t", http })).rejects.toThrow("Supabase 401 on /v1/projects: Unauthorized")
  })
})
