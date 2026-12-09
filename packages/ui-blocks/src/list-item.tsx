import type { FieldMeta } from "@bodash/core"
import { z } from "zod"
import { Ref } from "./format"
import { defaultFormat, FormatSchema, FormattedValue, ToneSchema, type Format } from "./formatters"

/**
 * One row of a list: a linked title, an optional status pill before it, a
 * muted subtitle line and a right-hand column — the shape of the commit,
 * run and deployment lists. Shared by `list` and `grouped-list`.
 */

/** A field to show: its name, or { field, format, tones } to say how. */
export const FieldRefSchema = z.union([
  z.string(),
  z.object({
    field: z.string(),
    format: FormatSchema.optional(),
    tones: z.record(z.string(), ToneSchema).optional().describe("For format 'badge': value → tone"),
  }),
])
export type FieldRef = z.infer<typeof FieldRefSchema>

const norm = (ref: FieldRef) => (typeof ref === "string" ? { field: ref } : ref)
export const refField = (ref: FieldRef) => norm(ref).field

export const ListItemSchema = z.object({
  title: z
    .object({ field: z.string(), href: z.string().default("url").describe("Field with the link target (default 'url')") })
    .describe("Main line, linked when the row has the href field, e.g. { field: 'message' }"),
  status: FieldRefSchema.optional().describe("Status pill before the title, e.g. 'status' (badge format by default)"),
  subtitle: z.array(FieldRefSchema).max(4).default([]).describe("Muted line under the title, values joined with ·, e.g. ['author', 'branch']"),
  aside: z.array(FieldRefSchema).max(3).default([]).describe("Right-hand column, one value per line, e.g. [{ field: 'sha', format: 'code' }, 'timestamp']"),
  refs: z.boolean().default(false).describe("Show the row's cross-system refs (e.g. JIRA keys) after the subtitle"),
})
export type ListItem = z.output<typeof ListItemSchema>

/** Fields a list item points at (for fieldRefs). */
export const listItemFields = (item: ListItem) => [
  item.title.field,
  ...(item.status ? [refField(item.status)] : []),
  ...item.subtitle.map(refField),
  ...item.aside.map(refField),
]

function Value({ row, fieldRef, fallback, fields }: { row: Record<string, unknown>; fieldRef: FieldRef; fallback?: Format; fields?: readonly FieldMeta[] }) {
  const { field, format, tones } = norm(fieldRef)
  return <FormattedValue row={row} field={field} options={{ format: format ?? fallback ?? defaultFormat(row, field, fields), tones }} />
}

const present = (row: Record<string, unknown>, ref: FieldRef) => {
  const v = row[refField(ref)]
  return v !== undefined && v !== null && v !== ""
}

export function ListItemRow({ row, item, fields }: { row: Record<string, unknown>; item: ListItem; fields?: readonly FieldMeta[] }) {
  const href = row[item.title.href]
  const title = String(row[item.title.field] ?? "—")
  const subtitle = item.subtitle.filter((r) => present(row, r))
  const refs = item.refs && Array.isArray(row.refs) ? (row.refs as string[]) : []
  return (
    <li className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
      <div className="min-w-0 space-y-1">
        <div className="flex min-w-0 items-center gap-2">
          {item.status && present(row, item.status) && <Value row={row} fieldRef={item.status} fallback="badge" fields={fields} />}
          {typeof href === "string" && /^https?:\/\//.test(href) ? (
            <a href={href} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium hover:underline">
              {title}
            </a>
          ) : (
            <span className="block truncate text-sm font-medium">{title}</span>
          )}
        </div>
        {(subtitle.length > 0 || refs.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {subtitle.map((r, i) => (
              <span key={refField(r)} className="inline-flex items-center gap-1.5">
                {i > 0 && <span aria-hidden>·</span>}
                <Value row={row} fieldRef={r} fallback={typeof r === "string" ? "text" : undefined} fields={fields} />
              </span>
            ))}
            {refs.map((r) => (
              <Ref key={r}>{r}</Ref>
            ))}
          </div>
        )}
      </div>
      {item.aside.length > 0 && (
        <div className="flex shrink-0 flex-col items-end gap-1 text-xs text-muted-foreground">
          {item.aside.map((r) => (
            <span key={refField(r)}>
              <Value row={row} fieldRef={r} fields={fields} />
            </span>
          ))}
        </div>
      )}
    </li>
  )
}
