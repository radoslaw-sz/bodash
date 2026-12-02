import { z } from "zod"
import { defineBlock } from "../define"
import { commits } from "../fixtures"
import { CommitHeatmapView } from "./commit-heatmap-view"

const RANGES = ["7d", "30d", "90d"] as const

const props = z.object({
  timeField: z.string().default("timestamp").describe("Date field of the rows to place on the grid, e.g. timestamp (commits) or createdAt"),
  range: z
    .enum(RANGES)
    .optional()
    .describe("Range the picker starts at (default 30d); match it with source.range. Picking another one re-reads the source with that range (≤ 90 days)."),
})

export default defineBlock({
  manifest: {
    id: "commit-heatmap",
    title: "Commit heatmap",
    description:
      "Activity per weekday × hour of day (UTC) as a 7 × 24 heatmap, with a 7d / 30d / 90d picker that re-reads the source with that range. Source: a list (no transform) of commits — or any entity with a date field named by timeField — with a range, e.g. github/commits { last: '30d' }. For counts per day / week use chart instead.",
    accepts: "any",
    shapes: ["list"],
    props,
    query: true,
    fieldRefs: (p) => [p.timeField],
    defaultWidth: 12,
    promotedFrom: { blockId: "commit-heatmap", versions: [4] },
    examples: [
      // From the sandbox block (v4): same props, same rows.
      {
        name: "Last 30 days",
        props: { timeField: "timestamp", range: "30d" },
        rows: [{ timestamp: "2026-11-30T09:12:00Z" }, { timestamp: "2026-11-28T15:40:00Z" }],
      },
      { name: "Commits (fixtures), 7 days", props: { range: "7d" }, rows: commits },
    ],
  },
  Component: ({ widget, rows, props: p, truncated, env }) => (
    <CommitHeatmapView
      times={rows.map((r) => r[p.timeField])}
      truncated={truncated}
      timeField={p.timeField}
      range={p.range ?? "30d"}
      ranges={RANGES}
      viewId={env?.viewId}
      widgetId={widget.id}
    />
  ),
})
