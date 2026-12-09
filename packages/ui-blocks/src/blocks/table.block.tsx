import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@bodash/ui/components/table"
import { cn } from "@bodash/ui/lib/utils"
import { z } from "zod"
import { defineBlock } from "../define"
import { Empty } from "../format"
import { defaultFormat, FormatSchema, FormattedValue, ToneSchema, type Format } from "../formatters"
import { pullRequests, perDay } from "../fixtures"

const ColumnSchema = z.object({
  field: z.string().describe("Field of the data (entity field for lists, 'bucket' or a metric for series)"),
  label: z.string().optional().describe("Header; default derived from the field name"),
  format: FormatSchema.optional(),
  href: z.string().optional().describe("For format 'link': field holding the URL (default 'url')"),
  tones: z
    .record(z.string(), ToneSchema)
    .optional()
    .describe("For format 'badge': value → tone (neutral | success | danger | warning | info), e.g. { failure: 'danger' }"),
})

const props = z.object({
  columns: z.array(ColumnSchema).min(1).max(8).describe("Columns in order; keep it to what matters (3–6)"),
  sort: z
    .string()
    .regex(/^-?[a-zA-Z][a-zA-Z0-9_]*$/)
    .optional()
    .describe("Field to sort rows by, '-' prefix = descending. Default: the data's order (lists newest first)."),
  pageSize: z.number().int().min(1).max(100).default(20).describe("Max rows shown (use ≤5 in dashboard cards)"),
  emptyState: z.string().optional().describe("Text shown when there are no rows, e.g. 'No stale pull requests'"),
})

const label = (field: string) => {
  const words = field.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const NUMERIC: Format[] = ["number", "duration"]

function sortRows(rows: Record<string, unknown>[], sort: string) {
  const desc = sort.startsWith("-")
  const key = sort.replace(/^-/, "")
  return [...rows].sort((a, b) => {
    const x = a[key]
    const y = b[key]
    if (x == null) return 1
    if (y == null) return -1
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))
    return desc ? -c : c
  })
}

export default defineBlock({
  manifest: {
    id: "table",
    title: "Table",
    description:
      "Generic table for any entity list (commits, PRs, runs, deployments…) or a series. You pick the columns and how each value is formatted. Prefer this over the fixed per-entity lists when the user asks for specific columns, a filtered list (with source.transform.where) or a ranking (series sorted by a metric).",
    accepts: "any",
    shapes: ["list", "series"],
    props,
    examples: [{ name: "Pull requests", props: { columns: [{ field: "title", format: "link" }, { field: "author" }, { field: "state" }, { field: "createdAt", label: "Opened" }] }, rows: pullRequests }, { name: "Ranking (series)", props: { columns: [{ field: "bucket", label: "Day" }, { field: "commits" }], sort: "-commits" }, shape: "series", rows: perDay }],
    fieldRefs: (p) => [...p.columns.flatMap((c) => [c.field, ...(c.href ? [c.href] : [])]), ...(p.sort ? [p.sort.replace(/^-/, "")] : [])],
    defaultWidth: 12,
  },
  Component: ({ rows, fields, props: { columns, sort, pageSize, emptyState } }) => {
    if (!rows.length) return <Empty>{emptyState ?? "No data"}</Empty>
    const shown = (sort ? sortRows(rows, sort) : rows).slice(0, pageSize)
    const formats = columns.map((c) => c.format ?? defaultFormat(shown[0]!, c.field, fields))
    return (
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((c, i) => (
              <TableHead key={c.field + i} className={cn(NUMERIC.includes(formats[i]!) && "text-right")}>
                {c.label ?? label(c.field)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((row, r) => (
            <TableRow key={String(row.id ?? row.bucket ?? r)}>
              {columns.map((c, i) => (
                <TableCell key={c.field + i} className={cn("max-w-md truncate", NUMERIC.includes(formats[i]!) && "text-right")}>
                  <FormattedValue row={row} field={c.field} options={{ format: formats[i]!, href: c.href, tones: c.tones }} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  },
})
