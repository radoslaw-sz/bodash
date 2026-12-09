import { z } from "zod"
import { defineBlock } from "../define"
import { Empty } from "../format"
import { commits, deployments } from "../fixtures"
import { formatText, FormatSchema } from "../formatters"
import { ListItemRow, ListItemSchema, listItemFields } from "../list-item"

const props = z.object({
  group: z
    .object({ format: FormatSchema.optional().describe("Group heading format; default 'date' for time buckets ('Nov 30'), else 'text'") })
    .default({})
    .describe("How group headings (the group key) are shown"),
  item: ListItemSchema.describe("How each item in a group is shown — same as the `list` block"),
  itemsPerGroup: z.number().int().min(1).max(50).default(5).describe("Items shown per group (1 = only the newest per group, e.g. what is live per environment)"),
  limit: z.number().int().min(1).max(50).default(10).describe("Groups shown"),
  emptyState: z.string().optional(),
})

const isDay = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)

export default defineBlock({
  manifest: {
    id: "grouped-list",
    title: "Grouped list",
    description:
      "Items under group headings. The source's transform must `groupBy` without `aggregate` (shape grouped: { key, items }) — e.g. commits grouped by day (groupBy timestamp, bucket day; sort '-key' for newest day first), or the newest ready deployment per environment (groupBy environment, itemsPerGroup 1). Items render like the `list` block.",
    accepts: "any",
    shapes: ["grouped"],
    props,
    fieldRefs: (p) => ["key", ...listItemFields(p.item)],
    examples: [
      {
        name: "Commits by day",
        props: { item: { title: { field: "message" }, subtitle: ["author"], aside: [{ field: "sha", format: "code" }] } },
        shape: "grouped",
        rows: [
          { key: "2026-11-30", items: commits.slice(0, 2) },
          { key: "2026-11-29", items: commits.slice(2) },
        ],
      },
      {
        name: "Live per environment",
        props: { group: { format: "text" }, item: { title: { field: "commitMessage" }, status: "status", aside: ["createdAt"] }, itemsPerGroup: 1 },
        shape: "grouped",
        rows: [
          { key: "production", items: deployments.slice(0, 1) },
          { key: "preview", items: deployments.slice(1) },
        ],
      },
    ],
    defaultWidth: 6,
  },
  Component: ({ rows, fields, props: { group, item, itemsPerGroup, limit, emptyState } }) => {
    if (!rows.length) return <Empty>{emptyState ?? "No data"}</Empty>
    return (
      <div className="space-y-4">
        {rows.slice(0, limit).map((g) => {
          const items = (g.items as Record<string, unknown>[] | undefined) ?? []
          const format = group.format ?? (isDay(g.key) ? "date" : "text")
          return (
            <section key={String(g.key)} className="space-y-2">
              <h3 className="flex items-baseline justify-between text-xs font-medium text-muted-foreground">
                <span>{formatText(g.key, format)}</span>
                <span className="tabular-nums">{items.length}</span>
              </h3>
              <ul className="divide-y">
                {items.slice(0, itemsPerGroup).map((row, i) => (
                  <ListItemRow key={String(row.id ?? i)} row={row} item={item} fields={fields} />
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    )
  },
})
