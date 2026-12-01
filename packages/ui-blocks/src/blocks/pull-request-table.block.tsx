import { z } from "zod"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@bodash/ui/components/table"
import { defineBlock } from "../define"
import { Empty, StatusPill, timeAgo } from "../format"
import { pullRequests } from "../fixtures"

export default defineBlock({
  manifest: {
    id: "pull-request-table",
    title: "Pull request table",
    description: "Table of pull requests with state, CI checks, author and last update.",
    accepts: ["pull-request"],
    props: z.object({ limit: z.number().int().positive().default(20) }),
    examples: [{ name: "Pull requests", props: {}, rows: pullRequests }],
    defaultWidth: 12,
  },
  Component: ({ data, props: { limit } }) => {
    if (!data.length) return <Empty />
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-16">#</TableHead>
            <TableHead>Title</TableHead>
            <TableHead>State</TableHead>
            <TableHead>Checks</TableHead>
            <TableHead>Author</TableHead>
            <TableHead className="text-right">Updated</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.slice(0, limit).map((pr) => (
            <TableRow key={pr.id}>
              <TableCell className="font-mono text-muted-foreground">{pr.number}</TableCell>
              <TableCell className="max-w-md">
                <a href={pr.url} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">
                  {pr.title}
                </a>
                <span className="text-xs text-muted-foreground">{pr.branch}</span>
              </TableCell>
              <TableCell><StatusPill status={pr.state} /></TableCell>
              <TableCell>{pr.checks ? <StatusPill status={pr.checks} /> : "—"}</TableCell>
              <TableCell className="text-muted-foreground">{pr.author}</TableCell>
              <TableCell className="text-right text-muted-foreground">{timeAgo(pr.updatedAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  },
})
