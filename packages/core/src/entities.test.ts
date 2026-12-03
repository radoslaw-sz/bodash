import { describe, expect, it } from "vitest"
import { ENTITY_KINDS, EntitySchema } from "./entities"
import { fieldOf, fieldsOf, TIME_FIELD } from "./fields"
import { applyTransform, rangeField, validateSource, type Transform } from "./transform"

const NOW = Date.parse("2026-12-01T12:00:00Z")
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString()
const base = (id: string) => ({ id, provider: "test", refs: [] })

const errors = [
  { ...base("e1"), kind: "error", title: "TypeError: x", project: "web", level: "error", status: "unresolved", events: 200, users: 80, firstSeen: ago(5), lastSeen: ago(1) },
  { ...base("e2"), kind: "error", title: "RangeError: y", project: "web", level: "fatal", status: "unresolved", events: 12, firstSeen: ago(30 * 24), lastSeen: ago(2) },
  { ...base("e3"), kind: "error", title: "Timeout", project: "api", level: "warning", status: "resolved", events: 9, firstSeen: ago(48), lastSeen: ago(40) },
]
const monitors = [
  { ...base("m1"), kind: "monitor", name: "Home", type: "http", status: "up", uptimePct: 99.9, lastCheckedAt: ago(0.1) },
  { ...base("m2"), kind: "monitor", name: "API", type: "http", status: "down", uptimePct: 98.5, statusSince: ago(0.5), lastCheckedAt: ago(0.1) },
  { ...base("m3"), kind: "monitor", name: "Export", type: "cron", status: "paused", lastCheckedAt: ago(72) },
]

describe("every entity kind", () => {
  it("has a time field that is a required date", () => {
    for (const kind of ENTITY_KINDS) {
      const f = fieldOf(kind, TIME_FIELD[kind])
      expect(f?.type, kind).toBe("date")
      expect(f?.optional, kind).toBeFalsy()
    }
  })
})

describe("error and monitor", () => {
  it("parse as entities", () => {
    for (const e of [...errors, ...monitors]) expect(EntitySchema.safeParse(e).error).toBeUndefined()
  })

  it("expose typed fields to transforms", () => {
    expect(fieldOf("error", "events")?.type).toBe("number")
    expect(fieldOf("error", "assignee")?.type).toBe("user")
    expect(fieldOf("error", "status")?.values).toEqual(["unresolved", "resolved", "ignored"])
    expect(fieldOf("monitor", "status")?.values).toEqual(["up", "down", "degraded", "paused", "pending"])
    expect(fieldOf("monitor", "statusSince")?.type).toBe("date")
    expect(fieldsOf("monitor").map((f) => f.name)).not.toContain("refs")
  })

  it("range on lastSeen by default, firstSeen for new errors", () => {
    expect(rangeField("error", { last: "7d" })).toBe("lastSeen")
    expect(rangeField("error", { field: "firstSeen", last: "1d" })).toBe("firstSeen")
    expect(validateSource("error", { range: { field: "firstSeen", last: "1d" } })).toEqual([])
    expect(rangeField("monitor", undefined)).toBe("lastCheckedAt")
  })

  it("unresolved errors and their events per project", () => {
    const t: Transform = {
      where: [{ field: "status", op: "eq", value: "unresolved" }],
      groupBy: { field: "project" },
      aggregate: [{ op: "count", as: "errors" }, { op: "sum", field: "events", as: "events" }],
    }
    expect(validateSource("error", { transform: t })).toEqual([])
    expect(applyTransform(errors, t, { kind: "error", now: NOW }).rows).toEqual([{ bucket: "web", errors: 2, events: 212 }])
  })

  it("monitors that are down, and the average uptime", () => {
    const down: Transform = { where: [{ field: "status", op: "in", value: ["down", "degraded"] }] }
    expect(applyTransform(monitors, down, { kind: "monitor", now: NOW }).rows.map((r) => (r as Record<string, unknown>).name)).toEqual(["API"])
    const kpis: Transform = { aggregate: [{ op: "count", as: "down", where: [{ field: "status", op: "eq", value: "down" }] }, { op: "avg", field: "uptimePct", as: "uptime" }] }
    expect(validateSource("monitor", { transform: kpis })).toEqual([])
    const [row] = applyTransform(monitors, kpis, { kind: "monitor", now: NOW }).rows as Record<string, number>[]
    expect(row).toMatchObject({ down: 1 })
    expect(row!.uptime).toBeCloseTo(99.2)
  })

  it("refuses fields of another kind", () => {
    expect(validateSource("monitor", { transform: { sort: "-events" } }).join()).toMatch(/events/)
  })
})
