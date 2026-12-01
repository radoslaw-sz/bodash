import { mkdtemp, readdir, stat, writeFile, chmod } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { saveConnection, writeFileAtomic } from "./store"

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
    await saveConnection({ id: "github:default", connector: "github", credentials: { token: "t" } })
    expect(await mode(path.join(dir, "config.json"))).toBe(0o600)
  })
})
