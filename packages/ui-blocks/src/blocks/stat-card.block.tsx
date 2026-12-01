import { z } from "zod"
import { cn } from "@bodash/ui/lib/utils"
import { defineBlock } from "../define"
import { pullRequests, commits } from "../fixtures"

const props = z.object({
  label: z.string().describe("Caption under the number"),
  where: z
    .object({ field: z.string(), in: z.array(z.string()) })
    .optional()
    .describe("Count only entities whose `field` value is one of `in`"),
  tone: z.enum(["default", "success", "danger", "warning"]).default("default"),
})

const toneClass = {
  default: "text-foreground",
  success: "text-success",
  danger: "text-destructive",
  warning: "text-warning",
}

export default defineBlock({
  manifest: {
    id: "stat-card",
    title: "Stat card",
    description: "A single number: count of entities from the source, optionally filtered. Use for KPIs (open PRs, failed deploys…). Counts one page per repository (~30–50 items); larger sources show e.g. \"30+\".",
    accepts: "any",
    props,
    examples: [{ name: "Open PRs", props: { label: "Open PRs", where: { field: "state", in: ["open", "draft"] } }, rows: pullRequests }, { name: "Truncated", props: { label: "Commits" }, rows: commits, truncated: true }],
    defaultWidth: 3,
  },
  Component: ({ data, truncated, props: { label, where, tone } }) => {
    const items = where
      ? data.filter((e) => where.in.includes(String((e as Record<string, unknown>)[where.field])))
      : data
    const muted = items.length === 0 && tone !== "default"
    return (
      <div className="flex flex-col gap-1">
        <span className={cn("text-3xl font-semibold tabular-nums", muted ? "text-muted-foreground" : toneClass[tone])}>
          {items.length}
          {truncated && (
            <span className="text-muted-foreground" title="The source has more items than one page — this is a lower bound">+</span>
          )}
        </span>
        <span className="text-sm text-muted-foreground">{label}</span>
      </div>
    )
  },
})
