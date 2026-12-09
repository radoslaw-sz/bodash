import { z } from "zod"
import { defineBlock } from "../define"
import { Empty } from "../format"
import { commits, runs } from "../fixtures"
import { ListItemRow, ListItemSchema, listItemFields } from "../list-item"

const props = ListItemSchema.extend({
  limit: z.number().int().min(1).max(100).default(10).describe("Max rows shown (≤5 in dashboard cards)"),
  emptyState: z.string().optional(),
})

export default defineBlock({
  manifest: {
    id: "list",
    title: "List",
    description:
      "Compact feed of any entities: a linked title, optional status pill, a muted subtitle line and a right-hand column (e.g. SHA and time). Use for recent commits, workflow runs, deployments — anything read top to bottom. Prefer `table` when the user wants columns to compare.",
    accepts: "any",
    shapes: ["list"],
    props,
    fieldRefs: (p) => listItemFields(p),
    examples: [
      {
        name: "Recent commits",
        props: { title: { field: "message" }, subtitle: ["author", "branch"], aside: [{ field: "sha", format: "code" }, "timestamp"], refs: true, limit: 5 },
        rows: commits,
      },
      {
        name: "Workflow runs",
        props: { title: { field: "name" }, status: "status", subtitle: ["branch", { field: "commitSha", format: "code" }], aside: ["startedAt", "durationSec"] },
        rows: runs,
      },
    ],
    defaultWidth: 6,
  },
  Component: ({ rows, fields, props: { limit, emptyState, ...item } }) => {
    if (!rows.length) return <Empty>{emptyState ?? "No data"}</Empty>
    return (
      <ul className="divide-y">
        {rows.slice(0, limit).map((row, i) => (
          <ListItemRow key={String(row.id ?? i)} row={row} item={item} fields={fields} />
        ))}
      </ul>
    )
  },
})
