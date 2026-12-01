import { z } from "zod"
import { defineBlock } from "../define"
import { Empty, Ref, timeAgo } from "../format"
import { commits } from "../fixtures"

export default defineBlock({
  manifest: {
    id: "commit-list",
    title: "Commit list",
    description: "Recent commits with author, branch and cross-system refs (e.g. JIRA keys).",
    accepts: ["commit"],
    props: z.object({
      limit: z.number().int().positive().default(10),
      showRefs: z.boolean().default(true),
    }),
    examples: [{ name: "Recent commits", props: { limit: 5 }, rows: commits }],
    defaultWidth: 6,
  },
  Component: ({ data, props: { limit, showRefs } }) => {
    if (!data.length) return <Empty />
    return (
      <ul className="divide-y">
        {data.slice(0, limit).map((c) => (
          <li key={c.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
            <div className="min-w-0 space-y-1">
              <a href={c.url} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium hover:underline">
                {c.message}
              </a>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span>{c.author}</span>
                {c.branch && <span>· {c.branch}</span>}
                {showRefs && c.refs.map((r) => <Ref key={r}>{r}</Ref>)}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1 text-xs text-muted-foreground">
              <Ref>{c.sha.slice(0, 7)}</Ref>
              <span>{timeAgo(c.timestamp)}</span>
            </div>
          </li>
        ))}
      </ul>
    )
  },
})
