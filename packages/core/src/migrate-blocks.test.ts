import { describe, expect, it } from "vitest"
import { migrateBlock, migrateViewInput } from "./view"

const src = (resource: string, extra: Record<string, unknown> = {}) => ({ connector: "github", resource, ...extra })

describe("legacy block migration", () => {
  it("stat-card → stat, where moved into the transform", () => {
    expect(migrateBlock({ id: "a", block: "stat-card", source: src("pull-requests"), props: { label: "Open PRs", where: { field: "state", in: ["open", "draft"] }, tone: "success" }, layout: { w: 3 } })).toEqual({
      id: "a",
      block: "stat",
      source: { connector: "github", resource: "pull-requests", transform: { where: [{ field: "state", op: "in", value: ["open", "draft"] }] } },
      props: { label: "Open PRs", tone: "success" },
      layout: { w: 3 },
    })
  })

  it("stat-card where is appended to an existing transform", () => {
    const out = migrateBlock({
      id: "a",
      block: "stat-card",
      source: src("pull-requests", { range: { last: "7d" }, transform: { where: [{ field: "author", op: "eq", value: "me" }], limit: 50 } }),
      props: { label: "x", where: { field: "state", in: ["open"] } },
    }) as { source: { range: unknown; transform: unknown } }
    expect(out.source.range).toEqual({ last: "7d" })
    expect(out.source.transform).toEqual({ where: [{ field: "author", op: "eq", value: "me" }, { field: "state", op: "in", value: ["open"] }], limit: 50 })
  })

  it("stat-card without where or tone", () => {
    expect(migrateBlock({ id: "a", block: "stat-card", source: src("commits"), props: { label: "Commits" } })).toEqual({ id: "a", block: "stat", source: src("commits"), props: { label: "Commits" } })
  })

  it("commit-list → list", () => {
    expect(migrateBlock({ id: "c", title: "Commits", block: "commit-list", source: src("commits"), props: { limit: 5, showRefs: false } })).toEqual({
      id: "c",
      title: "Commits",
      block: "list",
      source: src("commits"),
      props: { title: { field: "message" }, subtitle: ["author", "branch"], aside: [{ field: "sha", format: "code" }, "timestamp"], refs: false, limit: 5 },
    })
  })

  it("pipeline-runs → list with a status pill", () => {
    expect((migrateBlock({ id: "r", block: "pipeline-runs", source: src("workflow-runs") }) as { block: string; props: unknown }).props).toEqual({
      title: { field: "name" },
      status: "status",
      subtitle: ["branch", { field: "commitSha", format: "code" }, "event"],
      aside: ["startedAt", "durationSec"],
      limit: 10,
    })
  })

  it("pull-request-table → table", () => {
    const out = migrateBlock({ id: "p", block: "pull-request-table", source: src("pull-requests"), props: { limit: 5 } }) as { block: string; props: { columns: { field: string }[]; pageSize: number } }
    expect(out.block).toBe("table")
    expect(out.props.columns.map((c) => c.field)).toEqual(["number", "title", "state", "checks", "author", "updatedAt"])
    expect(out.props.pageSize).toBe(5)
  })

  it("deployment-list → table (project column optional)", () => {
    const cols = (showProject?: boolean) =>
      (migrateBlock({ id: "d", block: "deployment-list", source: { connector: "vercel", resource: "deployments" }, props: showProject === undefined ? {} : { showProject } }) as { props: { columns: { field: string }[]; pageSize: number } }).props
    expect(cols().columns.map((c) => c.field)).toEqual(["status", "project", "environment", "commitMessage", "creator", "durationSec", "createdAt"])
    expect(cols(false).columns.map((c) => c.field)).not.toContain("project")
    expect(cols().pageSize).toBe(20)
  })

  it("project-grid → table", () => {
    const out = migrateBlock({ id: "g", block: "project-grid", source: { connector: "vercel", resource: "projects" } }) as { block: string; props: { columns: { field: string }[] } }
    expect(out.block).toBe("table")
    expect(out.props.columns.map((c) => c.field)).toEqual(["name", "framework", "repo", "productionUrl", "updatedAt"])
  })

  it("is idempotent and leaves new blocks alone", () => {
    const view = {
      id: "v",
      title: "t",
      widgets: [{ id: "a", block: "stat-card", source: src("pull-requests"), props: { label: "x", where: { field: "state", in: ["open"] } } }],
      cards: [{ id: "summary", widgets: [{ id: "b", block: "commit-list", source: src("commits") }] }],
    }
    const once = migrateViewInput(view)
    expect(migrateViewInput(once)).toEqual(once)
    const w = (once as { widgets: { block: string }[]; cards: { widgets: { block: string }[] }[] })
    expect(w.widgets[0]!.block).toBe("stat")
    expect(w.cards[0]!.widgets[0]!.block).toBe("list")
    const table = { id: "t", block: "table", source: src("commits"), props: { columns: [{ field: "message" }] } }
    expect(migrateBlock(table)).toBe(table)
  })
})
