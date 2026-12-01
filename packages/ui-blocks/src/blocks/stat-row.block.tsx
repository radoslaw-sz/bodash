import { z } from "zod"
import { defineBlock } from "../define"
import { FormatSchema } from "../formatters"
import { STAT_TONES, StatValue } from "./stat.block"

const props = z.object({
  items: z
    .array(
      z.object({
        field: z.string().describe("Metric: an aggregate's `as`"),
        label: z.string(),
        tone: z.enum(STAT_TONES).default("default"),
        format: FormatSchema.optional().describe("number (default) or duration"),
      }),
    )
    .min(1)
    .max(6)
    .describe("One KPI per metric, side by side"),
})

export default defineBlock({
  manifest: {
    id: "stat-row",
    title: "Stat row",
    description:
      "Several KPIs side by side from ONE source and one fetch: source.transform.aggregate without groupBy gives one row of totals — e.g. count as ready where state eq open, count as drafts where state eq draft, count as failing where checks eq failing. Each item shows one of those metrics. (With groupBy, each metric is summed over the groups.)",
    accepts: "any",
    shapes: ["series"],
    props,
    fieldRefs: (p) => p.items.map((i) => i.field),
    examples: [
      {
        name: "Review queue",
        props: {
          items: [
            { field: "ready", label: "Ready for review", tone: "success" },
            { field: "drafts", label: "Drafts" },
            { field: "failing", label: "Failing checks", tone: "danger" },
          ],
        },
        shape: "series",
        rows: [{ bucket: "all", ready: 4, drafts: 2, failing: 0 }],
      },
    ],
    defaultWidth: 12,
  },
  Component: ({ rows, truncated, props: { items } }) => (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-4">
      {items.map((item) => (
        <StatValue
          key={item.field}
          value={rows.reduce((sum, r) => sum + (Number(r[item.field]) || 0), 0)}
          truncated={truncated}
          label={item.label}
          tone={item.tone}
          format={item.format}
        />
      ))}
    </div>
  ),
})
