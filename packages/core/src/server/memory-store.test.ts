import { describe, expect, it } from "vitest"
import { DemoReadOnlyError, createMemoryStore } from "./memory-store"

const view = { id: "github-overview", title: "GitHub overview", widgets: [{ id: "prs", block: "stat" }] }

describe("memory store", () => {
  it("keeps a scan, a view and a dashboard until it is locked", async () => {
    const store = createMemoryStore()
    const scan = await store.saveScan({
      schemaVersion: 2,
      repo: { id: "github.com/acme/storefront", name: "acme/storefront" },
      apps: [],
      integrations: [],
      proposals: [],
    })
    expect(scan.scannedAt).toBeTruthy()
    expect((await store.listScans()).map((s) => s.repo.id)).toEqual(["github.com/acme/storefront"])

    await store.saveView(view)
    await store.saveDashboard({ items: [{ viewId: "github-overview", cardId: "summary", x: 0, y: 0, w: 4, h: 4 }] })
    expect(await store.getView("github-overview")).toMatchObject({ title: "GitHub overview" })
    expect((await store.getDashboard())?.items).toHaveLength(1)
    expect(await store.configuredConnectorIds()).toEqual(new Set())
  })

  it("rejects writes after lock and still serves what was seeded", async () => {
    const store = createMemoryStore()
    await store.saveView(view)
    store.lock()

    await expect(store.saveView({ ...view, title: "changed" })).rejects.toBeInstanceOf(DemoReadOnlyError)
    await expect(store.deleteView(view.id)).rejects.toBeInstanceOf(DemoReadOnlyError)
    await expect(store.saveDashboard({ items: [] })).rejects.toBeInstanceOf(DemoReadOnlyError)
    await expect(store.saveConnection({ id: "github:default", connector: "github", credentials: { token: "t" } })).rejects.toBeInstanceOf(DemoReadOnlyError)
    await expect(store.saveScan({ schemaVersion: 2, repo: { id: "github.com/acme/other", name: "acme/other" }, apps: [], integrations: [], proposals: [] })).rejects.toBeInstanceOf(DemoReadOnlyError)

    expect(await store.getView(view.id)).toMatchObject({ title: "GitHub overview" })
    expect(await store.listConnections()).toEqual([])
  })

  it("drops a view's cards when the view is deleted", async () => {
    const store = createMemoryStore()
    await store.saveView(view)
    await store.saveDashboard({ items: [{ viewId: view.id, x: 0, y: 0, w: 4, h: 4 }] })
    expect(await store.deleteView(view.id)).toBe(true)
    expect(await store.getDashboard()).toEqual({ items: [] })
    expect(await store.deleteView(view.id)).toBe(false)
  })
})
