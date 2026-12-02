import { mkdtemp, readdir, readFile, rm, stat, writeFile, chmod } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { createFileStore, VIEWS_VERSION, writeFileAtomic } from "./store"

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "bodash-store-"))
  process.env.BODASH_DATA_DIR = dir
})

const mode = async (file: string) => (await stat(file)).mode & 0o777

describe("store writes", () => {
  it("writes atomically and leaves no temporary files", async () => {
    const file = path.join(dir, "a.json")
    await Promise.all(Array.from({ length: 20 }, (_, i) => writeFileAtomic(file, JSON.stringify({ i }))))
    expect(await readdir(dir)).toEqual(["a.json"])
  })
  it("keeps an existing file's mode", async () => {
    const file = path.join(dir, "b.json")
    await writeFile(file, "{}")
    await chmod(file, 0o640)
    await writeFileAtomic(file, "{ }")
    expect(await mode(file)).toBe(0o640)
  })
  it("stores credentials owner-only, even over a world-readable config.json", async () => {
    await writeFile(path.join(dir, "config.json"), JSON.stringify({ version: 2, connections: [] }))
    await chmod(path.join(dir, "config.json"), 0o644)
    await createFileStore().connections.save({ id: "github:default", connector: "github", credentials: { token: "t" } })
    expect(await mode(path.join(dir, "config.json"))).toBe(0o600)
  })
})

describe("views migration", () => {
  it("rewrites an older views.json once, keeping a copy", async () => {
    const listViews = () => createFileStore().views.list()
    const old = { version: 2, views: [{ id: "v", title: "t", widgets: [{ id: "a", block: "commit-list", source: { connector: "github", resource: "commits" } }] }] }
    await writeFile(path.join(dir, "views.json"), JSON.stringify(old))
    const views = await listViews()
    expect(views[0]!.widgets[0]!.block).toBe("list")
    const { readFile } = await import("node:fs/promises")
    expect(JSON.parse(await readFile(path.join(dir, "views.json"), "utf8")).version).toBe(3)
    expect(JSON.parse(await readFile(path.join(dir, "views.v2.json"), "utf8"))).toEqual(old)
    expect((await readdir(dir)).sort()).toEqual(["views.json", "views.v2.json"])
  })
})

describe("files from a newer BoDash", () => {
  it("are not downgraded: read, but refuse to write over", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "bodash-newer-"))
    try {
      const newer = { version: VIEWS_VERSION + 1, views: [{ id: "a", title: "A", widgets: [], createdBy: "ai", updatedAt: "2026-01-01T00:00:00.000Z" }], future: true }
      await writeFile(path.join(dir, "views.json"), JSON.stringify(newer))
      const store = createFileStore(() => dir)
      expect((await store.views.list()).map((v) => v.id)).toEqual(["a"])
      expect(JSON.parse(await readFile(path.join(dir, "views.json"), "utf8")).version).toBe(VIEWS_VERSION + 1)
      await expect(store.views.create({ id: "b", title: "B", widgets: [] })).rejects.toThrow(/newer BoDash/)
      expect(JSON.parse(await readFile(path.join(dir, "views.json"), "utf8")).future).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
