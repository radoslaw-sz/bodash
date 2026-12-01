import { mkdtemp, readdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { SANDBOX_LIMITS, SandboxBlockInputSchema, SandboxLimitError, type SandboxBlockStore } from "../sandbox"
import { createFileSandboxBlockStore } from "./sandbox-store"

let dir: string
let store: SandboxBlockStore
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "bodash-blocks-"))
  store = createFileSandboxBlockStore(() => dir)
})

const input = (id = "heatmap", code = "export default () => null") =>
  SandboxBlockInputSchema.parse({ id, title: "Heatmap", description: "d", code, inputs: { main: { shapes: ["list"] } }, examples: [{ name: "x" }] })
const compiled = { js: "x", css: "", sha256: "h" }

describe("file sandbox block store", () => {
  it("hands out consecutive versions to concurrent saves, without overwrites", async () => {
    const saved = await Promise.all(Array.from({ length: 12 }, (_, i) => store.save(input("heatmap", `// ${i}`), compiled, { kind: "ai" })))
    expect(saved.map((s) => s.version).sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1))
    const all = await store.versions("heatmap")
    expect(all.map((v) => v.version)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1))
    // each file holds the save that got its number
    for (const s of saved) expect((await store.get("heatmap", s.version))!.code).toBe(s.code)
    expect((await readdir(path.join(dir, "heatmap"))).filter((f) => f.startsWith(".tmp"))).toEqual([])
  })

  it("returns the newest version without a version number, and lists the newest of each block", async () => {
    await store.save(input("a"), compiled, {})
    await store.save(input("a", "// 2"), compiled, {})
    await store.save(input("b"), compiled, {})
    expect((await store.get("a"))!.version).toBe(2)
    expect((await store.get("a", 1))!.version).toBe(1)
    expect(await store.get("a", 3)).toBeUndefined()
    expect((await store.list()).map((v) => [v.id, v.version])).toEqual([
      ["a", 2],
      ["b", 1],
    ])
  })

  it("never reuses a removed version's number", async () => {
    await store.save(input(), compiled, {})
    await store.save(input(), compiled, {})
    expect(await store.removeVersion("heatmap", 2)).toBe(true)
    expect(await store.removeVersion("heatmap", 2)).toBe(false)
    expect((await store.get("heatmap"))!.version).toBe(1)
    expect((await store.save(input(), compiled, {})).version).toBe(3)
    expect((await store.versions("heatmap")).map((v) => v.version)).toEqual([1, 3])
  })

  it("limits existing versions per block; removed ones do not count", async () => {
    for (let i = 0; i < SANDBOX_LIMITS.versionsPerBlock; i++) await store.save(input(), compiled, {})
    await expect(store.save(input(), compiled, {})).rejects.toBeInstanceOf(SandboxLimitError)
    await store.removeVersion("heatmap", 1)
    expect((await store.save(input(), compiled, {})).version).toBe(SANDBOX_LIMITS.versionsPerBlock + 1)
  })

  it("removes a block with all its versions", async () => {
    await store.save(input(), compiled, {})
    expect(await store.remove("heatmap")).toBe(true)
    expect(await store.get("heatmap")).toBeUndefined()
    expect(await store.list()).toEqual([])
    expect(await store.remove("heatmap")).toBe(false)
  })
})
