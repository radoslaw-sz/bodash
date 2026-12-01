import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { createMemoryStore, DemoReadOnlyError } from "./memory-store"
import { createFileStore } from "./store"
import { describeStoreContract } from "./store-contract"

describeStoreContract("files", async (opts) => {
  const dir = await mkdtemp(path.join(tmpdir(), "bodash-store-"))
  return createFileStore(() => dir, opts)
})
describeStoreContract("memory", async (opts) => createMemoryStore(opts))

describe("memory store lock (public demo)", () => {
  it("serves what was seeded and refuses every write after lock", async () => {
    const s = createMemoryStore()
    await s.views.save({ id: "v", title: "V", widgets: [] })
    s.lock()
    expect(await s.views.get("v")).toMatchObject({ title: "V" })
    await expect(s.views.save({ id: "v", title: "x", widgets: [] })).rejects.toBeInstanceOf(DemoReadOnlyError)
    await expect(s.views.create({ id: "w", title: "x", widgets: [] })).rejects.toBeInstanceOf(DemoReadOnlyError)
    await expect(s.dashboard.update(() => ({ items: [] }))).rejects.toBeInstanceOf(DemoReadOnlyError)
    await expect(s.state.setOnboardingSkipped(true)).rejects.toBeInstanceOf(DemoReadOnlyError)
    await expect(s.connections.save({ id: "github:default", connector: "github", credentials: { t: "x" } })).rejects.toBeInstanceOf(DemoReadOnlyError)
    await expect(s.sandboxBlocks.remove("x")).rejects.toBeInstanceOf(DemoReadOnlyError)
    expect(await s.connections.list()).toEqual([])
  })
})
