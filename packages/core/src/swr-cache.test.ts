import { describe, expect, it } from "vitest"
import { cachePolicy } from "./cache-policy"
import { createSwrCache } from "./swr-cache"

const policy = cachePolicy("1m")

function setup() {
  let t = 0
  const tasks: (() => Promise<unknown>)[] = []
  const cache = createSwrCache({ now: () => t, background: (task) => void tasks.push(task) })
  let loads = 0
  const loader = async () => {
    loads++
    await new Promise((r) => setTimeout(r, 5))
    return `v${loads}`
  }
  return { cache, loader, loads: () => loads, tick: (ms: number) => (t += ms), runBackground: () => Promise.all(tasks.splice(0).map((f) => f())) }
}

describe("swr cache", () => {
  it("parallel callers on an empty cache share one load", async () => {
    const { cache, loader, loads } = setup()
    const results = await Promise.all(Array.from({ length: 8 }, () => cache.cached("k", policy, loader)))
    expect(loads()).toBe(1)
    expect(new Set(results.map((r) => r.value))).toEqual(new Set(["v1"]))
  })

  it("serves fresh entries without loading", async () => {
    const { cache, loader, loads, tick } = setup()
    await cache.cached("k", policy, loader)
    tick(30_000)
    expect((await cache.cached("k", policy, loader)).stale).toBe(false)
    expect(loads()).toBe(1)
  })

  it("serves stale entries at once and refreshes once in the background", async () => {
    const { cache, loader, loads, tick, runBackground } = setup()
    await cache.cached("k", policy, loader)
    tick(2 * 60_000)
    const stale = await Promise.all([cache.cached("k", policy, loader), cache.cached("k", policy, loader)])
    expect(stale.map((r) => [r.value, r.stale])).toEqual([["v1", true], ["v1", true]])
    await runBackground()
    expect(loads()).toBe(2) // two background tasks, one shared load
    expect(await cache.cached("k", policy, loader)).toMatchObject({ value: "v2", stale: false })
  })

  it("does not store failures and keeps the stale entry when a refresh fails", async () => {
    const { cache, tick, runBackground } = setup()
    await expect(cache.cached("k", policy, () => Promise.reject(new Error("boom")))).rejects.toThrow("boom")
    expect(cache.size).toBe(0)
    await cache.cached("k", policy, async () => "ok")
    tick(2 * 60_000)
    await cache.cached("k", policy, () => Promise.reject(new Error("boom")))
    await runBackground()
    expect((await cache.cached("k", policy, async () => "never")).value).toBe("ok")
  })

  it("drops tagged entries", async () => {
    const { cache, loader } = setup()
    await cache.cached("a", policy, loader, { tags: ["view:x"] })
    await cache.cached("b", policy, loader, { tags: ["view:y"] })
    cache.invalidate("view:x")
    expect(cache.size).toBe(1)
  })
})
