import { z } from "zod"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@bodash/ui/components/table"
import { defineBlock } from "../define"
import { Empty, Ref, StatusPill, duration, timeAgo } from "../format"
import { deployments } from "../fixtures"

export default defineBlock({
  manifest: {
    id: "deployment-list",
    title: "Deployment list",
    description: "Deployments with environment, status, commit, creator and build time.",
    accepts: ["deployment"],
    props: z.object({
      limit: z.number().int().positive().default(20),
      showProject: z.boolean().default(true),
    }),
    examples: [{ name: "Deployments", props: {}, rows: deployments }],
    defaultWidth: 12,
  },
  Component: ({ data, props: { limit, showProject } }) => {
    if (!data.length) return <Empty />
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Status</TableHead>
            {showProject && <TableHead>Project</TableHead>}
            <TableHead>Env</TableHead>
            <TableHead>Commit</TableHead>
            <TableHead>Creator</TableHead>
            <TableHead className="text-right">Build</TableHead>
            <TableHead className="text-right">Created</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.slice(0, limit).map((d) => (
            <TableRow key={d.id}>
              <TableCell><StatusPill status={d.status} /></TableCell>
              {showProject && (
                <TableCell>
                  <a href={d.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">{d.project}</a>
                </TableCell>
              )}
              <TableCell>
                <span className={d.environment === "production" ? "font-medium" : "text-muted-foreground"}>{d.environment}</span>
              </TableCell>
              <TableCell className="max-w-sm">
                <div className="flex items-center gap-2">
                  {d.commitSha && <Ref>{d.commitSha.slice(0, 7)}</Ref>}
                  <span className="truncate">{d.commitMessage}</span>
                </div>
                {d.branch && <span className="text-xs text-muted-foreground">{d.branch}</span>}
              </TableCell>
              <TableCell className="text-muted-foreground">{d.creator ?? "—"}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{duration(d.durationSec)}</TableCell>
              <TableCell className="text-right text-muted-foreground">{timeAgo(d.createdAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  },
})
