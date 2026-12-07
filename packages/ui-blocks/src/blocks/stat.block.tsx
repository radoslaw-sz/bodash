import { cn } from "@bodash/ui/lib/utils"
import { z } from "zod"
import { defineBlock } from "../define"
import { perDay, pullRequests } from "../fixtures"
import { formatText, FormatSchema } from "../formatters"

export const STAT_TONES = ["default", "success", "danger", "warning", "info"] as const

/** Colour only flags a problem: a good number (success, info) stays in the text colour. */
export const toneClass: Record<(typeof STAT_TONES)[number], string> = {
  default: "text-foreground",
  success: "text-foreground",
  danger: "text-destructive",
  warning: "text-warning",
  info: "text-foreground",
}

const REDUCERS = ["sum", "avg", "min", "max", "first", "last"] as const

const props = z.object({
  label: z.string().describe("Caption under the number"),
  value: z
    .object({ field: z.string().describe("Number field (an aggregate's `as` for series)"), reduce: z.enum(REDUCERS).default("sum") })
    .optional()
    .describe("Omit to count the rows (filter them with source.transform.where). Set it to reduce a field over the rows, e.g. sum of a series metric."),
  format: FormatSchema.optional().describe("number (default) or duration"),
  tone: z.enum(STAT_TONES).default("default").describe("danger / warning colour the number when it is above zero (a problem); success / info / default keep the text colour"),
})

function reduce(values: number[], how: (typeof REDUCERS)[number]): number {
  if (!values.length) return 0
  switch (how) {
    case "sum":
      return values.reduce((a, b) => a + b, 0)
    case "avg":
      return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100
    case "min":
      return Math.min(...values)
    case "max":
      return Math.max(...values)
    case "first":
      return values[0]!
    case "last":
      return values.at(-1)!
  }
}

export function StatValue({ value, truncated, label, tone, format = "number" }: { value: number; truncated?: boolean; label: string; tone: (typeof STAT_TONES)[number]; format?: Parameters<typeof formatText>[1] }) {
  const muted = value === 0 && tone !== "default"
  return (
    <div className="flex flex-col gap-1">
      <span className={cn("text-3xl font-semibold tabular-nums", muted ? "text-muted-foreground" : toneClass[tone])}>
        {formatText(value, format)}
        {truncated && (
          <span className="text-muted-foreground" title="The source has more items than were fetched — this is a lower bound">
            +
          </span>
        )}
      </span>
      <span className="text-sm text-muted-foreground">{label}</span>
    </div>
  )
}

export default defineBlock({
  manifest: {
    id: "stat",
    title: "Stat",
    description:
      "One number with a caption (KPI): the count of the source's rows — narrow them with source.transform.where (e.g. state in [open, draft]) — or a field reduced over the rows (e.g. sum of a series metric, avg build time with format duration). Shows \"N+\" when the source had more than was fetched. For several KPIs over one source use `stat-row`.",
    accepts: "any",
    shapes: ["list", "series"],
    props,
    fieldRefs: (p) => (p.value ? [p.value.field] : []),
    examples: [
      { name: "Open PRs (count)", props: { label: "Open PRs", tone: "success" }, rows: pullRequests },
      { name: "Commits this week (sum of a series)", props: { label: "Commits this week", value: { field: "commits" } }, shape: "series", rows: perDay },
      { name: "Lower bound", props: { label: "Open PRs" }, rows: pullRequests, truncated: true },
    ],
    defaultWidth: 3,
  },
  Component: ({ rows, truncated, props: { label, value, format, tone } }) => {
    const n = value ? reduce(rows.map((r) => Number(r[value.field])).filter(Number.isFinite), value.reduce) : rows.length
    return <StatValue value={n} truncated={truncated} label={label} tone={tone} format={format} />
  },
})
