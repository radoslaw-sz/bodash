import { PGlite } from "@electric-sql/pglite"
import { SandboxBlockInputSchema } from "@bodash/core"
import { createMemoryStore } from "@bodash/core/server"
import { describe, expect, it } from "vitest"
import { pgliteDb } from "./db"
import { importStore } from "./import"
import { createPostgresStore } from "./store"

const block = (code: string) => SandboxBlockInputSchema.parse({ id: "heatmap", title: "H", description: "d", code, inputs: { main: { shapes: ["list"] } }, examples: [{ name: "e" }] })
const compiled = { js: "x", css: "", sha256: "h" }

describe("importStore", () => {
  it("copies views, dashboard, scans, state and sandbox blocks with their numbers; not connections", async () => {
    const from = createMemoryStore()
    await from.views.save({ id: "v", title: "V", widgets: [{ id: "w", block: "sandbox", props: { blockId: "heatmap", version: 3, props: {} } }] })
    await from.dashboard.save({ items: [{ viewId: "v", cardId: "summary", x: 0, y: 0, w: 4, h: 4 }] })
    await from.scans.save({ schemaVersion: 2, repo: { id: "github.com/a/b", name: "a/b" }, apps: [], integrations: [], proposals: [], scannedAt: "2026-11-01T00:00:00Z" })
    await from.state.setDismissed("views", "x", true)
    await from.state.setRepoConnection("github.com/a/b", "github", "github:work")
    await from.state.setOnboardingSkipped(true)
    await from.connections.save({ id: "github:work", connector: "github", credentials: { token: "secret" } })
    for (const n of [1, 2, 3]) await from.sandboxBlocks.save(block(`// ${n}`), compiled, { kind: "ai" })
    await from.sandboxBlocks.removeVersion("heatmap", 2)

    const db = pgliteDb(await PGlite.create())
    const to = createPostgresStore(db, { connections: createMemoryStore().connections })
    const report = await importStore(from, to)
    expect(report).toMatchObject({ views: 1, dashboardCards: 1, scans: 1, dismissed: 1, repoConnections: 1, sandboxBlocks: 1, sandboxVersions: 2 })
    expect(report.skipped.join()).toMatch(/1 connections/)
    expect((await to.sandboxBlocks.versions("heatmap")).map((v) => [v.version, v.code])).toEqual([
      [1, "// 1"],
      [3, "// 3"],
    ])
    expect(await to.state.get()).toEqual(await from.state.get())
    expect((await to.scans.get("github.com/a/b"))?.scannedAt).toBe("2026-11-01T00:00:00Z")
    expect(await to.dashboard.get()).toEqual(await from.dashboard.get())
    await expect(importStore(from, to)).rejects.toThrow(/not empty/)
    await db.close()
  })
})
