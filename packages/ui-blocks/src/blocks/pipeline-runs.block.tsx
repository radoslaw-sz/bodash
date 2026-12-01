import { z } from "zod"
import { defineBlock } from "../define"
import { Empty, Ref, StatusPill, duration, timeAgo } from "../format"
import { runs } from "../fixtures"

export default defineBlock({
  manifest: {
    id: "pipeline-runs",
    title: "Pipeline runs",
    description: "CI/CD pipeline runs with status, branch, commit and duration.",
    accepts: ["pipeline-run"],
    props: z.object({ limit: z.number().int().positive().default(10) }),
    examples: [{ name: "Runs", props: {}, rows: runs }],
    defaultWidth: 6,
  },
  Component: ({ data, props: { limit } }) => {
    if (!data.length) return <Empty />
    return (
      <ul className="divide-y">
        {data.slice(0, limit).map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <StatusPill status={r.status} />
                <a href={r.url} target="_blank" rel="noreferrer" className="truncate text-sm font-medium hover:underline">
                  {r.name}
                </a>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="truncate">{r.branch}</span>
                <Ref>{r.commitSha.slice(0, 7)}</Ref>
                {r.event && <span>· {r.event}</span>}
              </div>
            </div>
            <div className="shrink-0 text-right text-xs text-muted-foreground">
              <div>{timeAgo(r.startedAt)}</div>
              <div className="tabular-nums">{duration(r.durationSec)}</div>
            </div>
          </li>
        ))}
      </ul>
    )
  },
})
