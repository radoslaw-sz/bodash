import { z } from "zod"
import { defineBlock } from "../define"
import { Empty, timeAgo } from "../format"
import { projects } from "../fixtures"

export default defineBlock({
  manifest: {
    id: "project-grid",
    title: "Project grid",
    description: "Cards for deployable projects/apps with framework, repo and production URL.",
    accepts: ["project"],
    props: z.object({}),
    examples: [{ name: "Projects", props: {}, rows: projects }],
    defaultWidth: 12,
  },
  Component: ({ data }) => {
    if (!data.length) return <Empty />
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.map((p) => (
          <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="rounded-lg border p-3 transition-colors hover:bg-muted/50">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium">{p.name}</span>
              {p.framework && <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{p.framework}</span>}
            </div>
            <div className="mt-1 truncate text-sm text-muted-foreground">{p.productionUrl?.replace(/^https?:\/\//, "")}</div>
            <div className="mt-2 flex justify-between text-xs text-muted-foreground">
              <span className="truncate">{p.repo}</span>
              <span>{timeAgo(p.updatedAt)}</span>
            </div>
          </a>
        ))}
      </div>
    )
  },
})
