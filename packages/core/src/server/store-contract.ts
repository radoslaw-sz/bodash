import { describe, expect, it } from "vitest"
import { z } from "zod"
import { SANDBOX_LIMITS, SandboxBlockInputSchema, SandboxLimitError, type SandboxBlockStore } from "../sandbox"
import { RUN_RESET_MS, type PortalStore, type StoreOptions } from "../store"
import { strictAccepts, type BlockMigrations, type ViewSpec } from "../view"

/**
 * The behaviour every PortalStore implementation must have — run against
 * files, memory and Postgres (`@bodash/core/testing`). `make` returns a fresh,
 * empty store for each test, with the given options.
 */

const view = (id: string, title = id) => ({ id, title, widgets: [{ id: "w", block: "note", props: { text: "x" } }] })
const scan = (id: string, scannedAt?: string) => ({ schemaVersion: 2, repo: { id, name: id }, apps: [], integrations: [], proposals: [], ...(scannedAt && { scannedAt }) })
const item = (viewId: string, y = 0) => ({ viewId, cardId: "summary", x: 0, y, w: 4, h: 4 })

export function describeStoreContract(name: string, make: (opts?: StoreOptions) => Promise<PortalStore>) {
  describe(`PortalStore contract: ${name}`, () => {
    it("views: create refuses a taken id, save upserts, delete reports", async () => {
      const s = await make()
      expect(await s.views.list()).toEqual([])
      expect(await s.views.create(view("a"))).toMatchObject({ id: "a", updatedAt: expect.any(String) })
      expect(await s.views.create(view("a", "again"))).toBeUndefined()
      await s.views.save(view("a", "changed"))
      await s.views.save(view("b"))
      expect((await s.views.get("a"))?.title).toBe("changed")
      expect((await s.views.list()).map((v) => v.id).sort()).toEqual(["a", "b"])
      expect(await s.views.delete("a")).toBe(true)
      expect(await s.views.delete("a")).toBe(false)
      expect(await s.views.get("a")).toBeUndefined()
    })

    it("views: concurrent saves of different views keep all of them", async () => {
      const s = await make()
      await Promise.all(Array.from({ length: 15 }, (_, i) => s.views.save(view(`v${i}`))))
      expect((await s.views.list()).length).toBe(15)
    })

    it("views: migrated on read (legacy blocks)", async () => {
      const s = await make()
      await s.views.save({ id: "legacy", title: "L", widgets: [{ id: "a", block: "commit-list", source: { connector: "github", resource: "commits" } }] })
      expect((await s.views.get("legacy"))!.widgets[0]!.block).toBe("list")
    })

    it("dashboard: null until saved; update never loses concurrent changes", async () => {
      const s = await make()
      expect(await s.dashboard.get()).toBeNull()
      const seen: (string | null)[] = []
      await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          s.dashboard.update(async (current) => {
            seen.push(current === null ? null : "set")
            await new Promise((r) => setTimeout(r, 1))
            return { items: [...(current?.items ?? []), item(`v${i}`, i * 4)] }
          }),
        ),
      )
      expect((await s.dashboard.get())!.items).toHaveLength(20)
      expect(seen.filter((x) => x === null)).toHaveLength(1)
      await s.dashboard.save({ items: [] })
      expect(await s.dashboard.get()).toEqual({ items: [] })
    })

    it("scans: upsert by repo id, newest first", async () => {
      const s = await make()
      await s.scans.save(scan("github.com/a/one", "2026-01-01T00:00:00Z"))
      await s.scans.save(scan("github.com/a/two", "2026-02-01T00:00:00Z"))
      const saved = await s.scans.save(scan("github.com/a/three"))
      expect(saved.scannedAt).toBeTruthy()
      expect((await s.scans.list()).map((x) => x.repo.id)).toEqual(["github.com/a/three", "github.com/a/two", "github.com/a/one"])
      expect((await s.scans.get("github.com/a/one"))?.repo.name).toBe("github.com/a/one")
      expect(await s.scans.get("github.com/a/none")).toBeNull()
      expect(await s.scans.delete("github.com/a/one")).toBe(true)
      expect(await s.scans.delete("github.com/a/one")).toBe(false)
      await expect(s.scans.save({ repo: {} })).rejects.toThrow()
    })

    it("progress: appends within a run, concurrently; finish; delete", async () => {
      const s = await make()
      const ev = (message: string) => ({ repoId: "r", step: "repo" as const, message, findings: [] })
      await Promise.all(["a", "b", "c", "d", "e"].map((m) => s.progress.append(ev(m))))
      const p = (await s.progress.get("r"))!
      expect(p.status).toBe("running")
      expect(p.events.map((e) => e.message).sort()).toEqual(["a", "b", "c", "d", "e"])
      await s.progress.finish("r", "repo", "done!")
      expect(await s.progress.get("r")).toMatchObject({ status: "done", summary: "done!" })
      await s.progress.finish("r", "repo", "again") // no-op when not running
      expect((await s.progress.get("r"))!.summary).toBe("done!")
      // a finished run → the next event starts a new one
      expect((await s.progress.append(ev("new"))).events).toHaveLength(1)
      await s.progress.append({ ...ev("boom"), error: "aborted" })
      expect((await s.progress.get("r"))!.status).toBe("failed")
      expect((await s.progress.list()).map((x) => x.repoId)).toEqual(["r"])
      await s.progress.delete("r")
      expect(await s.progress.get("r")).toBeNull()
    })

    it("progress: a run that went quiet restarts", async () => {
      const s = await make()
      const realNow = Date.now
      try {
        const t0 = realNow()
        Date.now = () => t0
        await s.progress.append({ repoId: "q", step: "repo", message: "one", findings: [] })
        Date.now = () => t0 + RUN_RESET_MS + 1000
        const p = await s.progress.append({ repoId: "q", step: "apps", message: "two", findings: [] })
        expect(p.events.map((e) => e.message)).toEqual(["two"])
      } finally {
        Date.now = realNow
      }
    })

    it("state: picks, dismissed, onboarding, forgetting a connection", async () => {
      const s = await make()
      expect(await s.state.get()).toEqual({ dismissed: { integrations: [], views: [] }, onboardingSkipped: false, repoConnections: {} })
      await Promise.all([
        s.state.setRepoConnection("r1", "github", "github:work"),
        s.state.setRepoConnection("r2", "github", "github:work"),
        s.state.setRepoConnection("r2", "vercel", "vercel:acme"),
        s.state.setDismissed("views", "b", true),
        s.state.setDismissed("views", "a", true),
        s.state.setOnboardingSkipped(true),
      ])
      await s.state.setDismissed("integrations", "jira", true)
      await s.state.setDismissed("integrations", "jira", false)
      expect(await s.state.get()).toEqual({
        dismissed: { integrations: [], views: ["a", "b"] },
        onboardingSkipped: true,
        repoConnections: { r1: { github: "github:work" }, r2: { github: "github:work", vercel: "vercel:acme" } },
      })
      await s.state.forgetConnection("github:work")
      expect((await s.state.get()).repoConnections).toEqual({ r2: { vercel: "vercel:acme" } })
      await s.state.setRepoConnection("r2", "vercel", undefined)
      expect((await s.state.get()).repoConnections).toEqual({})
    })

    it("connections: save, list by connector, delete", async () => {
      const s = await make()
      if (s.connections.readOnly) return
      await s.connections.save({ id: "github:default", connector: "github", credentials: { token: "a" } })
      await s.connections.save({ id: "github:work", connector: "github", credentials: { token: "b" } })
      await s.connections.save({ id: "vercel:default", connector: "vercel", credentials: { token: "c" } })
      await s.connections.save({ id: "github:work", connector: "github", name: "Work", credentials: { token: "b2" } })
      expect((await s.connections.list("github")).map((c) => c.id).sort()).toEqual(["github:default", "github:work"])
      expect(await s.connections.get("github:work")).toMatchObject({ name: "Work", credentials: { token: "b2" } })
      expect(await s.connections.configuredConnectorIds()).toEqual(new Set(["github", "vercel"]))
      await s.connections.delete("vercel:default")
      expect(await s.connections.configuredConnectorIds()).toEqual(new Set(["github"]))
    })

    describeSandboxBlockStoreContract(async () => (await make()).sandboxBlocks)
    describeBlockMigrationContract(make)
  })
}

// ── Promoted sandbox blocks ─────────────────────────────────────────────────

const HeatmapProps = z.object({ timeField: z.string().default("timestamp"), range: z.enum(["7d", "30d", "90d"]).optional() })

/**
 * A block catalog that changes between deploys, consulted by the store on
 * every call: "promoted" = this build has the catalog block `heatmap`
 * (promotedFrom commit-heatmap v3, v4); "reverted" = the promotion PR was
 * reverted (or an older instance in a rolling deploy) — `heatmap` is unknown.
 */
function changingCatalog() {
  let mode: "promoted" | "reverted" = "promoted"
  const promotion = { to: "heatmap", blockId: "commit-heatmap", versions: [3, 4], accepts: strictAccepts(HeatmapProps) }
  const blocks: BlockMigrations = {
    get promotions() {
      return mode === "promoted" ? [promotion] : []
    },
    known: (b) => b !== "gone" && (b !== "heatmap" || mode === "promoted"),
  }
  return { blocks, set: (m: typeof mode) => void (mode = m) }
}

const commits = { connector: "github", resource: "commits", range: { last: "30d" } }
const deploys = { connector: "vercel", resource: "deployments" }
const sandboxWidget = (id: string, version: number, props: Record<string, unknown> = { timeField: "timestamp", range: "30d" }) => ({
  id,
  block: "sandbox",
  source: commits,
  sources: { deploys },
  props: { blockId: "commit-heatmap", version, props },
  layout: { w: 12 },
})
const heatmapView = () => ({
  id: "heat",
  title: "Heat",
  widgets: [
    sandboxWidget("covered", 4),
    sandboxWidget("other-version", 5),
    sandboxWidget("unknown-prop", 4, { timeField: "timestamp", colour: "red" }),
    { id: "gone", block: "gone", props: { x: 1 } },
  ],
  cards: [{ id: "summary", widgets: [sandboxWidget("covered", 3)] }],
})
const byId = (v: ViewSpec | undefined) => Object.fromEntries(v!.widgets.map((w) => [w.id, w]))
const withoutTime = (v: ViewSpec | undefined) => ({ ...v!, updatedAt: undefined })

export function describeBlockMigrationContract(make: (opts?: StoreOptions) => Promise<PortalStore>) {
  describe("promoted sandbox blocks", () => {
    it("move to the catalog block on read and save, keeping sources, props and origin", async () => {
      const s = await make({ blocks: changingCatalog().blocks })
      await s.views.save(heatmapView())
      const v = await s.views.get("heat")
      expect(byId(v).covered).toEqual({
        id: "covered",
        block: "heatmap",
        source: commits,
        sources: { deploys },
        props: { timeField: "timestamp", range: "30d" },
        layout: { w: 12 },
        origin: { blockId: "commit-heatmap", version: 4 },
      })
      expect(v!.cards![0]!.widgets[0]).toMatchObject({ block: "heatmap", origin: { blockId: "commit-heatmap", version: 3 } })
      expect((await s.views.list())[0]).toEqual(v)
    })

    it("leave the rest as it is: versions not promoted, props the block would drop, unknown blocks without origin", async () => {
      const s = await make({ blocks: changingCatalog().blocks })
      await s.views.save(heatmapView())
      const w = byId(await s.views.get("heat"))
      expect(w["other-version"]).toEqual(sandboxWidget("other-version", 5))
      expect(w["unknown-prop"]).toEqual(sandboxWidget("unknown-prop", 4, { timeField: "timestamp", colour: "red" }))
      expect(w.gone).toEqual({ id: "gone", block: "gone", props: { x: 1 } })
    })

    it("are idempotent: reading and saving again changes nothing", async () => {
      const s = await make({ blocks: changingCatalog().blocks })
      await s.views.save(heatmapView())
      const first = await s.views.get("heat")
      expect(withoutTime(await s.views.get("heat"))).toEqual(withoutTime(first))
      await s.views.save(first!)
      expect(withoutTime(await s.views.get("heat"))).toEqual(withoutTime(first))
    })

    it("move back to the sandbox block when the catalog block is gone (revert), and forward again", async () => {
      const catalog = changingCatalog()
      const s = await make({ blocks: catalog.blocks })
      await s.views.save(heatmapView())
      const promoted = await s.views.get("heat")

      catalog.set("reverted")
      const reverted = await s.views.get("heat")
      expect(byId(reverted).covered).toEqual(sandboxWidget("covered", 4))
      expect(reverted!.cards![0]!.widgets[0]).toEqual(sandboxWidget("covered", 3))
      await s.views.save(reverted!) // stored as sandbox widgets now
      expect(withoutTime(await s.views.get("heat"))).toEqual(withoutTime(reverted))

      catalog.set("promoted")
      expect(withoutTime(await s.views.get("heat"))).toEqual(withoutTime(promoted))
    })

    it("change nothing without block options", async () => {
      const s = await make()
      await s.views.save(heatmapView())
      expect(byId(await s.views.get("heat")).covered).toEqual(sandboxWidget("covered", 4))
    })
  })
}

const block = (id = "heatmap", code = "export default () => null") =>
  SandboxBlockInputSchema.parse({ id, title: "Heatmap", description: "d", code, inputs: { main: { shapes: ["list"] } }, examples: [{ name: "x" }] })
const compiled = { js: "x", css: "", sha256: "h" }

export function describeSandboxBlockStoreContract(make: () => Promise<SandboxBlockStore>) {
  describe("sandbox blocks", () => {
    it("hands out consecutive versions to concurrent saves, without overwrites", async () => {
      const store = await make()
      const saved = await Promise.all(Array.from({ length: 12 }, (_, i) => store.save(block("heatmap", `// ${i}`), compiled, { kind: "ai" })))
      expect(saved.map((s) => s.version).sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1))
      expect((await store.versions("heatmap")).map((v) => v.version)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1))
      for (const s of saved) expect((await store.get("heatmap", s.version))!.code).toBe(s.code)
    })

    it("returns the newest version without a number and lists the newest of each block", async () => {
      const store = await make()
      await store.save(block("a"), compiled, {})
      await store.save(block("a", "// 2"), compiled, {})
      await store.save(block("b"), compiled, {})
      expect((await store.get("a"))!.version).toBe(2)
      expect((await store.get("a", 1))!.version).toBe(1)
      expect(await store.get("a", 3)).toBeUndefined()
      expect((await store.list()).map((v) => [v.id, v.version])).toEqual([
        ["a", 2],
        ["b", 1],
      ])
    })

    it("never reuses a removed version's number", async () => {
      const store = await make()
      await store.save(block(), compiled, {})
      await store.save(block(), compiled, {})
      expect(await store.removeVersion("heatmap", 2)).toBe(true)
      expect(await store.removeVersion("heatmap", 2)).toBe(false)
      expect((await store.get("heatmap"))!.version).toBe(1)
      expect((await store.save(block(), compiled, {})).version).toBe(3)
      expect((await store.versions("heatmap")).map((v) => v.version)).toEqual([1, 3])
    })

    it("limits existing versions per block; removed ones do not count", async () => {
      const store = await make()
      for (let i = 0; i < SANDBOX_LIMITS.versionsPerBlock; i++) await store.save(block(), compiled, {})
      await expect(store.save(block(), compiled, {})).rejects.toBeInstanceOf(SandboxLimitError)
      await store.removeVersion("heatmap", 1)
      expect((await store.save(block(), compiled, {})).version).toBe(SANDBOX_LIMITS.versionsPerBlock + 1)
    })

    it("removes a block with all its versions", async () => {
      const store = await make()
      await store.save(block(), compiled, {})
      expect(await store.remove("heatmap")).toBe(true)
      expect(await store.get("heatmap")).toBeUndefined()
      expect(await store.list()).toEqual([])
      expect(await store.remove("heatmap")).toBe(false)
      // numbers are not reused: a cached bundle of v1 must never mean another block
      expect((await store.save(block(), compiled, {})).version).toBe(2)
    })
  })
}
