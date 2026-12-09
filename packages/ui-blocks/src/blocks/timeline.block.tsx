import { cn } from "@bodash/ui/lib/utils"
import { z } from "zod"
import { defineBlock } from "../define"
import { Empty, toneOf, type Tone } from "../format"
import { deployments } from "../fixtures"
import { formatText, FormattedValue, defaultFormat, ToneSchema } from "../formatters"
import { FieldRefSchema, refField } from "../list-item"

const props = z.object({
  time: z.string().describe("Date field placing each item on the timeline, e.g. 'createdAt'"),
  title: z.object({ field: z.string(), href: z.string().default("url") }).describe("Item heading, linked when the row has the href field"),
  status: z
    .object({ field: z.string(), tones: z.record(z.string(), ToneSchema).optional() })
    .optional()
    .describe("Colours the item's dot, e.g. { field: 'status' } (usual status colours, or tones: value → tone)"),
  detail: z.array(FieldRefSchema).max(4).default([]).describe("Muted line under the heading, e.g. ['environment', 'branch', 'creator']"),
  limit: z.number().int().min(1).max(100).default(10),
  emptyState: z.string().optional(),
})

const dot: Record<Tone, string> = {
  neutral: "bg-muted-foreground/50",
  success: "bg-success",
  danger: "bg-destructive",
  warning: "bg-warning",
  info: "bg-info",
}

export default defineBlock({
  manifest: {
    id: "timeline",
    title: "Timeline",
    description:
      "Items on a vertical time axis, newest first, each with a coloured status dot — the history of something: deployments of a project, a release's runs, incidents. Use `list` for a plain feed, `table` to compare columns.",
    accepts: "any",
    shapes: ["list"],
    props,
    fieldRefs: (p) => [p.time, p.title.field, ...(p.status ? [p.status.field] : []), ...p.detail.map(refField)],
    examples: [
      {
        name: "Deployments",
        props: { time: "createdAt", title: { field: "commitMessage" }, status: { field: "status" }, detail: ["environment", "branch", "creator"] },
        rows: deployments,
      },
    ],
    defaultWidth: 6,
  },
  Component: ({ rows, fields, props: p }) => {
    if (!rows.length) return <Empty>{p.emptyState ?? "No data"}</Empty>
    return (
      <ol className="relative space-y-4 border-l pl-5">
        {rows.slice(0, p.limit).map((row, i) => {
          const status = p.status ? String(row[p.status.field] ?? "") : ""
          const tone = p.status ? (p.status.tones?.[status] ?? toneOf(status)) : "neutral"
          const href = row[p.title.href]
          const title = String(row[p.title.field] ?? "—")
          return (
            <li key={String(row.id ?? i)} className="relative">
              <span className={cn("absolute top-1.5 -left-[25px] size-2.5 rounded-full ring-4 ring-card", dot[tone])} title={status || undefined} />
              <div className="flex items-baseline justify-between gap-3">
                {typeof href === "string" && /^https?:\/\//.test(href) ? (
                  <a href={href} target="_blank" rel="noreferrer" className="truncate text-sm font-medium hover:underline">
                    {title}
                  </a>
                ) : (
                  <span className="truncate text-sm font-medium">{title}</span>
                )}
                <time dateTime={String(row[p.time] ?? "")} className="shrink-0 text-xs text-muted-foreground">
                  {formatText(row[p.time], "relative")}
                </time>
              </div>
              {p.detail.length > 0 && (
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  {p.detail.map((r, k) => (
                    <span key={refField(r)} className="inline-flex items-center gap-1.5">
                      {k > 0 && <span aria-hidden>·</span>}
                      <FormattedValue
                        row={row}
                        field={refField(r)}
                        options={typeof r === "string" ? { format: "text" } : { format: r.format ?? defaultFormat(row, r.field, fields), tones: r.tones }}
                      />
                    </span>
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    )
  },
})
