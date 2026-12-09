import { fieldOf, isBuiltinKind, type FieldMeta } from "@bodash/core"
import { Avatar, AvatarFallback, AvatarImage } from "@bodash/ui/components/avatar"
import { cn } from "@bodash/ui/lib/utils"
import type { ReactNode } from "react"
import { z } from "zod"
import { duration, Ref, StatusPill, timeAgo, type Tone } from "./format"

/**
 * Formatters: a closed set of ways to show one value. Declarative blocks
 * (table, chart axes) name them in props; the default follows the field's type.
 */

export const FORMATS = ["text", "number", "date", "relative", "duration", "link", "badge", "avatar", "code"] as const
export type Format = (typeof FORMATS)[number]

export const TONES = ["neutral", "success", "danger", "warning", "info"] as const satisfies readonly Tone[]
export const ToneSchema = z.enum(TONES)

export const FormatSchema = z
  .enum(FORMATS)
  .describe(
    "text; number; date (e.g. 'Nov 30'); relative ('3d ago'); duration (seconds → '2m 5s'); link (text linking to the `href` field, default 'url'); badge (status pill, colour from `tones` or the usual status colours); avatar (user login with picture); code (monospace, e.g. SHAs). Default follows the field type: date → relative, duration → duration, user → avatar, enum → badge, url → link, number → number.",
  )

const DEFAULT_FORMAT: Record<FieldMeta["type"], Format> = {
  string: "text",
  number: "number",
  date: "relative",
  enum: "badge",
  url: "link",
  user: "avatar",
  duration: "duration",
}

/** The format a value gets when the spec names none: from the field's type (the rows' `fields`, else a built-in kind's), else from the JS value. */
export function defaultFormat(row: Record<string, unknown>, field: string, fields?: readonly FieldMeta[]): Format {
  const kind = row.kind
  const meta = fields?.find((f) => f.name === field) ?? (typeof kind === "string" && isBuiltinKind(kind) ? fieldOf(kind, field) : undefined)
  if (meta) return DEFAULT_FORMAT[meta.type]
  return typeof row[field] === "number" ? "number" : "text"
}

const dateFmt = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" })
const dateTimeFmt = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })
const numberFmt = new Intl.NumberFormat("en")

/** Plain-text form of a value (axis ticks, tooltips). */
export function formatText(value: unknown, format: Format): string {
  if (value === undefined || value === null || value === "") return "—"
  switch (format) {
    case "number":
      return typeof value === "number" ? numberFmt.format(value) : String(value)
    case "date": {
      const s = String(value)
      const t = Date.parse(s)
      if (Number.isNaN(t)) return s
      // Hour buckets / timestamps carry a time; day buckets ('2026-11-30') do not.
      return s.length > 10 ? dateTimeFmt.format(t) : dateFmt.format(t)
    }
    case "relative":
      return Number.isNaN(Date.parse(String(value))) ? String(value) : timeAgo(String(value))
    case "duration":
      return typeof value === "number" ? duration(Math.round(value)) : String(value)
    default:
      return String(value)
  }
}

const initials = (name: string) =>
  name
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("")

export interface FormatOptions {
  format: Format
  /** Field holding the link target for `link` (default 'url'). */
  href?: string
  /** Value → tone for `badge`. */
  tones?: Record<string, Tone>
}

/** A value of `row[field]` rendered with a formatter. */
export function FormattedValue({ row, field, options }: { row: Record<string, unknown>; field: string; options: FormatOptions }): ReactNode {
  const value = row[field]
  if (value === undefined || value === null || value === "") return <span className="text-muted-foreground">—</span>
  switch (options.format) {
    case "link": {
      const href = row[options.href ?? "url"]
      const text = String(value)
      return typeof href === "string" && /^https?:\/\//.test(href) ? (
        <a href={href} target="_blank" rel="noreferrer" className="font-medium hover:underline">
          {text}
        </a>
      ) : (
        <span className="font-medium">{text}</span>
      )
    }
    case "badge": {
      const tone = options.tones?.[String(value)]
      return <StatusPill status={String(value)} tone={tone} />
    }
    case "avatar": {
      const login = String(value)
      // Only GitHub logins map onto a picture; everything else gets initials.
      const src = row.provider === "github" && /^[\w-]+$/.test(login) ? `https://github.com/${login}.png?size=40` : undefined
      return (
        <span className="inline-flex items-center gap-2">
          <Avatar className="size-5">
            {src && <AvatarImage src={src} alt="" />}
            <AvatarFallback className="text-[10px]">{initials(login)}</AvatarFallback>
          </Avatar>
          <span className="text-muted-foreground">{login}</span>
        </span>
      )
    }
    case "code":
      return <Ref>{String(value)}</Ref>
    case "number":
    case "duration":
      return <span className="tabular-nums">{formatText(value, options.format)}</span>
    case "relative":
    case "date":
      return (
        <time dateTime={String(value)} title={String(value)} className={cn("whitespace-nowrap text-muted-foreground")}>
          {formatText(value, options.format)}
        </time>
      )
    default:
      return String(value)
  }
}
