import { z } from "zod"
import { defineBlock } from "../define"
import { Empty } from "../format"
import { FormatSchema, ToneSchema } from "../formatters"
import { ChartView } from "./chart-view"
import { perDay } from "../fixtures"

/** Theme colours: tones map onto status colours, untoned series take the chart palette in order. */
const TONE_COLOR = {
  neutral: "var(--muted-foreground)",
  success: "var(--success)",
  danger: "var(--destructive)",
  warning: "var(--warning)",
  info: "var(--info)",
} as const
const PALETTE = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"]

const props = z.object({
  type: z
    .enum(["bar", "line", "area", "pie", "radial"])
    .default("bar")
    .describe("bar: counts per bucket; line / area: trends over time; pie / radial: shares of a few categories (one slice per row, sized by the first series) — e.g. deployments per environment"),
  x: z
    .object({
      field: z.string().default("bucket"),
      format: FormatSchema.optional().describe("Axis labels; default 'date' for time buckets, else 'text'"),
      tones: z
        .record(z.string(), ToneSchema)
        .optional()
        .describe("pie / radial: category value → tone, e.g. { production: 'success', preview: 'info' }; others take the chart palette"),
    })
    .default({ field: "bucket" })
    .describe("Category axis — normally the series' 'bucket'"),
  series: z
    .array(
      z.object({
        field: z.string().describe("Metric of the series (an aggregate's `as`)"),
        label: z.string().optional(),
        tone: ToneSchema.optional().describe("Colour by meaning (success / danger / warning / info / neutral); default: the chart palette"),
      }),
    )
    .min(1)
    .max(6)
    .describe("One bar / line per metric"),
  stacked: z.boolean().default(false).describe("Stack the series (e.g. success + failed deployments per day)"),
  valueFormat: FormatSchema.optional().describe("Format of metric values — 'duration' for times in seconds; default 'number'"),
  height: z.number().int().min(80).max(600).default(220).describe("Plot height in px (use ~140 in dashboard cards)"),
  emptyState: z.string().optional(),
})

const isDay = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)

export default defineBlock({
  manifest: {
    id: "chart",
    title: "Chart",
    description:
      "Bar / line / area chart of a series: source.transform must groupBy (dates need a bucket: hour | day | week | month) and aggregate — each aggregate's `as` is a metric you can plot. E.g. commits per day, deployments per environment, average run duration per week. The chart only draws; all counting happens in the transform.",
    accepts: "any",
    shapes: ["series"],
    props,
    examples: [
      { name: "Commits per day", props: { type: "bar", series: [{ field: "commits", label: "Commits" }] }, shape: "series", rows: perDay },
      {
        name: "Deployments per environment (pie)",
        props: { type: "pie", x: { field: "bucket", tones: { production: "success", preview: "info" } }, series: [{ field: "deployments" }] },
        shape: "series",
        rows: [
          { bucket: "production", deployments: 6 },
          { bucket: "preview", deployments: 14 },
        ],
      },
    ],
    fieldRefs: (p) => [p.x.field, ...p.series.map((s) => s.field)],
    defaultWidth: 12,
  },
  Component: ({ rows, props: p }) => {
    if (!rows.length) return <Empty>{p.emptyState ?? "No data in this range"}</Empty>
    let untoned = 0
    const series = p.series.map((s) => ({
      field: s.field,
      label: s.label ?? s.field,
      color: s.tone ? TONE_COLOR[s.tone] : PALETTE[untoned++ % PALETTE.length]!,
    }))
    return (
      <ChartView
        type={p.type}
        rows={rows}
        x={{ field: p.x.field, format: p.x.format ?? (isDay(rows[0]?.[p.x.field]) ? "date" : "text") }}
        series={series}
        valueFormat={p.valueFormat ?? "number"}
        stacked={p.stacked}
        height={p.height}
        categoryColors={rows.map((r, i) => {
          const tone = p.x.tones?.[String(r[p.x.field])]
          return tone ? TONE_COLOR[tone] : PALETTE[i % PALETTE.length]!
        })}
      />
    )
  },
})
