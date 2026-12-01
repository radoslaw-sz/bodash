import { describe, expect, it } from "vitest"
import { fieldOf, fieldsOf } from "./fields"
import { applyTransform, fetchPlan, filterRange, resolveRange, resolveTime, shapeOf, validateSource, validateTransform, type Transform } from "./transform"

const NOW = Date.parse("2026-11-30T12:00:00Z")
const day = (n: number) => new Date(NOW - n * 86_400_000).toISOString()

const prs = [
  { id: "1", number: 1, title: "A", author: "ann", state: "open", createdAt: day(5) },
  { id: "2", number: 2, title: "B", author: "bob", state: "open", createdAt: day(1) },
  { id: "3", number: 3, title: "C", author: "ann", state: "draft", createdAt: day(10) },
  { id: "4", number: 4, title: "D", author: "cid", state: "merged", createdAt: day(2) },
]
const commits = [
  { id: "a", sha: "a", author: "ann", timestamp: day(0) },
  { id: "b", sha: "b", author: "bob", timestamp: day(0) },
  { id: "c", sha: "c", author: "ann", timestamp: day(3) },
]

describe("fields", () => {
  it("derives types from annotated entity schemas", () => {
    expect(fieldOf("pull-request", "createdAt")?.type).toBe("date")
    expect(fieldOf("pull-request", "author")?.type).toBe("user")
    expect(fieldOf("pull-request", "state")).toMatchObject({ type: "enum", values: ["open", "draft", "merged", "closed"] })
    expect(fieldOf("pull-request", "checks")).toMatchObject({ type: "enum", optional: true })
    expect(fieldOf("pull-request", "number")?.type).toBe("number")
    expect(fieldOf("pipeline-run", "durationSec")).toMatchObject({ type: "duration", optional: true })
    expect(fieldOf("commit", "url")?.type).toBe("url")
  })
  it("hides bookkeeping fields", () => {
    const names = fieldsOf("commit").map((f) => f.name)
    expect(names).not.toContain("kind")
    expect(names).not.toContain("origin")
    expect(names).not.toContain("refs")
  })
})

describe("time", () => {
  it("resolves relative values", () => {
    expect(resolveTime("-3d", NOW)).toBe(NOW - 3 * 86_400_000)
    expect(resolveTime("-12h", NOW)).toBe(NOW - 12 * 3_600_000)
    expect(resolveTime("now", NOW)).toBe(NOW)
    expect(resolveTime("2026-01-01T00:00:00Z", NOW)).toBe(Date.parse("2026-01-01T00:00:00Z"))
  })
  it("aligns 'last' in days to whole days including today", () => {
    expect(resolveRange({ last: "30d" }, NOW)).toEqual({ since: "2026-11-01T00:00:00.000Z" })
    expect(resolveRange({ last: "24h" }, NOW)).toEqual({ since: "2026-11-29T12:00:00.000Z" })
  })
  it("filters by range", () => {
    expect(filterRange(prs, "createdAt", resolveRange({ last: "3d" }, NOW)).map((p) => p.id)).toEqual(["2", "4"])
  })
})

describe("applyTransform", () => {
  it("filters with relative dates (PRs open longer than 3 days)", () => {
    const t: Transform = { where: [{ field: "state", op: "in", value: ["open", "draft"] }, { field: "createdAt", op: "lt", value: "-3d" }] }
    const out = applyTransform(prs, t, { kind: "pull-request", now: NOW, defaultSort: "-createdAt" })
    expect(out.shape).toBe("list")
    expect((out.rows as { id?: string }[]).map((r) => r.id)).toEqual(["1", "3"])
  })
  it("sorts and limits lists", () => {
    const out = applyTransform(prs, { sort: "number", limit: 2 }, { kind: "pull-request", now: NOW })
    expect((out.rows as { id?: string }[]).map((r) => r.id)).toEqual(["1", "2"])
  })
  it("counts per day and fills empty days across the range", () => {
    const range = resolveRange({ last: "7d" }, NOW)
    const out = applyTransform(commits, { groupBy: { field: "timestamp", bucket: "day" }, aggregate: [{ op: "count", as: "count" }] }, { kind: "commit", now: NOW, range })
    expect(out.shape).toBe("series")
    expect(out.rows).toHaveLength(7)
    expect(out.rows[0]).toEqual({ bucket: "2026-11-24", count: 0 })
    expect(out.rows.at(-1)).toEqual({ bucket: "2026-11-30", count: 2 })
    expect((out.rows as { bucket?: string }[]).find((r) => r.bucket === "2026-11-27")).toEqual({ bucket: "2026-11-27", count: 1 })
  })
  it("groups by a plain field, sorted by the first metric", () => {
    const out = applyTransform(prs, { groupBy: { field: "author" }, aggregate: [{ op: "count", as: "prs" }] }, { kind: "pull-request", now: NOW })
    expect(out.rows[0]).toEqual({ bucket: "ann", prs: 2 })
  })
  it("supports conditional and numeric aggregates", () => {
    const runs = [
      { startedAt: day(0), status: "success", durationSec: 60 },
      { startedAt: day(0), status: "failure", durationSec: 120 },
    ]
    const out = applyTransform(
      runs,
      {
        groupBy: { field: "startedAt", bucket: "day" },
        aggregate: [
          { op: "count", as: "failed", where: [{ field: "status", op: "eq", value: "failure" }] },
          { op: "avg", field: "durationSec", as: "avg" },
        ],
      },
      { kind: "pipeline-run", now: NOW },
    )
    expect(out.rows).toEqual([{ bucket: "2026-11-30", failed: 1, avg: 90 }])
  })
  it("groups without aggregate into grouped", () => {
    const out = applyTransform(prs, { groupBy: { field: "state" } }, { kind: "pull-request", now: NOW })
    expect(out.shape).toBe("grouped")
    expect(out.rows.map((g) => ("key" in g ? g.key : ""))).toEqual(["draft", "merged", "open"])
  })
})

describe("shapeOf / validateTransform", () => {
  it("derives the shape", () => {
    expect(shapeOf(undefined)).toBe("list")
    expect(shapeOf({ groupBy: { field: "author" } })).toBe("grouped")
    expect(shapeOf({ groupBy: { field: "author" }, aggregate: [{ op: "count", as: "n" }] })).toBe("series")
  })
  it("accepts valid transforms", () => {
    expect(validateTransform("commit", { groupBy: { field: "timestamp", bucket: "day" }, aggregate: [{ op: "count", as: "count" }], sort: "bucket" })).toEqual([])
    expect(validateTransform("pull-request", { where: [{ field: "createdAt", op: "lt", value: "-3d" }], sort: "-createdAt" })).toEqual([])
  })
  it("reports unknown fields, wrong ops and missing buckets", () => {
    const errs = (t: Transform) => validateTransform("pull-request", t).join("\n")
    expect(errs({ where: [{ field: "nope", op: "eq", value: 1 }] })).toMatch(/unknown field 'nope'/)
    expect(errs({ where: [{ field: "title", op: "lt", value: "x" }] })).toMatch(/needs a number, duration or date/)
    expect(errs({ where: [{ field: "state", op: "eq", value: "weird" }] })).toMatch(/one of open/)
    expect(errs({ groupBy: { field: "createdAt" }, aggregate: [{ op: "count", as: "n" }] })).toMatch(/set bucket/)
    expect(errs({ groupBy: { field: "author", bucket: "day" }, aggregate: [{ op: "count", as: "n" }] })).toMatch(/only applies to date/)
    expect(errs({ groupBy: { field: "author" }, aggregate: [{ op: "sum", field: "title", as: "n" }] })).toMatch(/number or duration/)
    expect(errs({ groupBy: { field: "author" }, aggregate: [{ op: "count", as: "n" }], sort: "-title" })).toMatch(/not an output field/)
  })
})

import { cachePolicy, cacheState, stableKey, ttlMs } from "./cache-policy"

describe("cache policy", () => {
  it("parses ttls", () => {
    expect(ttlMs("30s")).toBe(30_000)
    expect(ttlMs("5m")).toBe(300_000)
    expect(() => ttlMs("5d")).toThrow()
  })
  it("classifies entries as fresh, stale or expired", () => {
    const p = cachePolicy("5m")
    expect(cacheState(undefined, NOW, p)).toBe("expired")
    expect(cacheState(NOW - 60_000, NOW, p)).toBe("fresh")
    expect(cacheState(NOW - 10 * 60_000, NOW, p)).toBe("stale")
    expect(cacheState(NOW - 2 * 3_600_000, NOW, p)).toBe("expired")
  })
  it("builds keys independent of key order", () => {
    expect(stableKey({ b: 1, a: { d: 2, c: [1, { f: 1, e: 2 }] } })).toBe(stableKey({ a: { c: [1, { e: 2, f: 1 }], d: 2 }, b: 1 }))
  })
})

describe("fetchPlan", () => {
  const iso = (n: number) => new Date(NOW - n * 86_400_000).toISOString()
  it("pages oldest-first up to the where bound (PRs open longer than 3 days)", () => {
    const plan = fetchPlan("pull-request", { transform: { where: [{ field: "createdAt", op: "lt", value: "-3d" }] } }, NOW)
    expect(plan).toEqual({ range: { field: "createdAt", since: undefined, until: iso(3) }, order: "asc" })
  })
  it("pages newest-first inside a range and narrows it with where", () => {
    const plan = fetchPlan("pull-request", { range: { last: "30d" }, transform: { where: [{ field: "createdAt", op: "lt", value: "-3d" }] } }, NOW)
    expect(plan.order).toBe("desc")
    expect(plan.range).toEqual({ field: "createdAt", since: "2026-11-01T00:00:00.000Z", until: iso(3) })
  })
  it("pages oldest-first for an ascending list without a lower bound", () => {
    expect(fetchPlan("pull-request", { transform: { sort: "createdAt" } }, NOW).order).toBe("asc")
    expect(fetchPlan("pull-request", { transform: { sort: "-createdAt" } }, NOW).order).toBe("desc")
  })
  it("follows range.field and ignores where on other fields", () => {
    const plan = fetchPlan("pull-request", { range: { field: "updatedAt", last: "24h" }, transform: { where: [{ field: "createdAt", op: "lt", value: "-3d" }] } }, NOW)
    expect(plan).toEqual({ range: { field: "updatedAt", since: iso(1) }, order: "desc" })
  })
})

describe("validateSource", () => {
  it("checks range.field", () => {
    expect(validateSource("pull-request", { range: { field: "updatedAt", last: "7d" } })).toEqual([])
    expect(validateSource("pull-request", { range: { field: "title", last: "7d" } }).join()).toMatch(/not a date/)
    expect(validateSource("pull-request", { range: { field: "nope", last: "7d" } }).join()).toMatch(/unknown field/)
  })
})

import { buildCatalog } from "./catalog"
import { getPrompt } from "./prompts"

describe("create-view prompt", () => {
  it("outlines the ViewSpec instead of embedding its JSON schema", () => {
    const catalog = buildCatalog([], [], () => "not-connected")
    const text = getPrompt("create-view")!.render({ catalog, scans: [], discovery: { connectors: [] } as never, repositories: [], dismissedViews: [], portalUrl: "http://x", args: {} })
    expect(text).toContain("## ViewSpec (outline")
    expect(text).not.toContain('"$schema"')
    expect(text.length).toBeLessThan(15_000)
  })
})

describe("totals (aggregate without groupBy)", () => {
  it("returns one row with bucket 'all'", () => {
    const t: Transform = {
      aggregate: [
        { op: "count", as: "open", where: [{ field: "state", op: "eq", value: "open" }] },
        { op: "count", as: "drafts", where: [{ field: "state", op: "eq", value: "draft" }] },
        { op: "count", as: "all" },
      ],
    }
    expect(validateTransform("pull-request", t)).toEqual([])
    expect(shapeOf(t)).toBe("series")
    expect(applyTransform(prs, t, { kind: "pull-request", now: NOW })).toEqual({ shape: "series", rows: [{ bucket: "all", open: 2, drafts: 1, all: 4 }] })
  })
  it("exposes key + item fields for grouped output", async () => {
    const { outputFields } = await import("./transform")
    const names = outputFields("commit", { groupBy: { field: "timestamp", bucket: "day" } }).map((f) => f.name)
    expect(names.slice(0, 2)).toEqual(["key", "id"])
    expect(names).toContain("message")
  })
})

describe("grouped by time", () => {
  it("does not add empty groups (only series fill empty buckets)", () => {
    const out = applyTransform(commits, { groupBy: { field: "timestamp", bucket: "day" }, sort: "-key" }, { kind: "commit", now: NOW, range: resolveRange({ last: "7d" }, NOW) })
    expect(out.shape).toBe("grouped")
    expect((out.rows as { key: string; items: unknown[] }[]).map((g) => [g.key, g.items.length])).toEqual([["2026-11-30", 2], ["2026-11-27", 1]])
  })
})
