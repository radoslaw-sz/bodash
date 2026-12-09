import { z } from "zod"
import { kindInfo, type EntityKindInfo, type FieldMeta, type KindLike } from "./fields"

const fieldIn = (k: EntityKindInfo, name: string) => k.fields.find((f) => f.name === name)

/**
 * Transforms: a closed set of operations the Portal runs on a source's data
 * after fetching it (server side), before a block renders it — filter, group
 * (with time buckets), aggregate, sort, limit. Anything beyond this set
 * belongs in a block, not in the spec.
 *
 * The data shape is derived, never stored: no `groupBy` → `list` (entities);
 * `groupBy` + `aggregate` → `series` ({ bucket, [as]: number }[]);
 * `groupBy` alone → `grouped` ({ key, items }[]).
 */

// ── Time values ────────────────────────────────────────────────────────────

const RELATIVE = /^-(\d+)([hdw])$/
const DURATION = /^(\d+)([hdw])$/
const UNIT_MS = { h: 3_600_000, d: 86_400_000, w: 7 * 86_400_000 } as const

export const TimeValueSchema = z
  .string()
  .refine((v) => v === "now" || RELATIVE.test(v) || !Number.isNaN(Date.parse(v)), "ISO date, 'now' or relative like '-3d' / '-12h' / '-2w'")
  .describe("ISO date, 'now' or relative to now: '-3d', '-12h', '-2w'")

/** Absolute time (ms) of an ISO date, 'now' or a relative value like '-3d'. */
export function resolveTime(value: string, now: number): number {
  if (value === "now") return now
  const rel = RELATIVE.exec(value)
  if (rel) return now - Number(rel[1]) * UNIT_MS[rel[2] as keyof typeof UNIT_MS]
  const t = Date.parse(value)
  if (Number.isNaN(t)) throw new Error(`Not a time value: ${value}`)
  return t
}

export const RangeSchema = z
  .object({
    field: z
      .string()
      .optional()
      .describe("Date field the window applies to; default: the entity's time field (marked 'range default' in the field list), e.g. updatedAt instead of createdAt"),
    last: z
      .string()
      .regex(DURATION, "e.g. '30d', '24h', '4w'")
      .optional()
      .describe("Trailing window, e.g. '30d' (30 whole days including today), '24h', '4w'"),
    since: TimeValueSchema.optional(),
    until: TimeValueSchema.optional(),
  })
  .refine((r) => !(r.last && r.since), "Use either 'last' or 'since', not both")
  .describe(
    "Time window of the data on one date field (`field`, default: the entity's time field). The connector fetches every page inside it; without a range, a where bound on its field or groupBy / aggregate only the newest page is fetched.",
  )

export type Range = z.infer<typeof RangeSchema>
export interface ResolvedRange {
  since?: string
  until?: string
}

const startOfDay = (t: number) => t - (t % UNIT_MS.d)

/** Range → absolute ISO bounds. `last` in days/weeks is aligned to whole UTC days (30d = today + 29 previous days). */
export function resolveRange(range: Range | undefined, now: number): ResolvedRange | undefined {
  if (!range) return undefined
  const out: ResolvedRange = {}
  if (range.last) {
    const [, n, unit] = DURATION.exec(range.last)!
    const span = Number(n) * UNIT_MS[unit as keyof typeof UNIT_MS]
    out.since = new Date(unit === "h" ? now - span : startOfDay(now) - span + UNIT_MS.d).toISOString()
  } else if (range.since) out.since = new Date(resolveTime(range.since, now)).toISOString()
  if (range.until) out.until = new Date(resolveTime(range.until, now)).toISOString()
  return out
}

/** Keeps records whose time field lies inside the range (records without it are dropped). */
export function filterRange<T extends object>(rows: T[], timeField: string, range: ResolvedRange | undefined): T[] {
  if (!range?.since && !range?.until) return rows
  const since = range.since ? Date.parse(range.since) : -Infinity
  const until = range.until ? Date.parse(range.until) : Infinity
  return rows.filter((r) => {
    const v = (r as Record<string, unknown>)[timeField]
    const t = typeof v === "string" ? Date.parse(v) : NaN
    return t >= since && t <= until
  })
}

// ── Spec ───────────────────────────────────────────────────────────────────

export const WHERE_OPS = ["eq", "ne", "in", "nin", "lt", "lte", "gt", "gte", "contains"] as const
export const BUCKETS = ["hour", "day", "week", "month"] as const
export const AGGREGATE_OPS = ["count", "sum", "avg", "min", "max"] as const

const Scalar = z.union([z.string(), z.number(), z.boolean()])

export const WhereSchema = z
  .object({
    field: z.string(),
    op: z.enum(WHERE_OPS),
    value: z.union([Scalar, z.array(Scalar)]),
  })
  .describe(
    "Condition on a field. eq/ne: equal; in/nin: value is a list; lt/lte/gt/gte: number, duration or date fields only (dates: ISO or relative '-3d' — createdAt lt '-3d' = older than 3 days); contains: case-insensitive substring.",
  )

export const GroupBySchema = z
  .object({
    field: z.string(),
    bucket: z.enum(BUCKETS).optional().describe("Required for date fields: time bucket (UTC). Empty buckets inside the range are filled with 0."),
  })
  .describe("Group records by a field; the group key becomes the 'bucket' field of the output")

export const AggregateSchema = z
  .object({
    op: z.enum(AGGREGATE_OPS),
    field: z.string().optional().describe("Number or duration field; required for every op except count"),
    where: z.array(WhereSchema).optional().describe("Count/sum only matching records, e.g. one series per status"),
    as: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/, "identifier").describe("Output field name, e.g. 'count'"),
  })
  .describe("Metric per group")

export const TransformSchema = z
  .object({
    where: z.array(WhereSchema).optional().describe("All conditions must hold"),
    groupBy: GroupBySchema.optional(),
    aggregate: z.array(AggregateSchema).min(1).optional(),
    sort: z
      .string()
      .regex(/^-?[a-zA-Z][a-zA-Z0-9_]*$/)
      .optional()
      .describe("Output field to sort by, '-' prefix = descending, e.g. '-count'. Default: lists newest first, time series by bucket, other series by the first metric descending."),
    limit: z.number().int().min(1).max(1000).optional().describe("Keep the first N rows after sorting"),
  })
  .describe(
    "Server-side transform of the source's data (closed set of operations). Output shape: list (no groupBy, no aggregate); series (groupBy + aggregate: one row per group; aggregate alone: one row of totals, bucket 'all'); grouped (groupBy alone: { key, items }).",
  )

export type Where = z.infer<typeof WhereSchema>
export type Transform = z.infer<typeof TransformSchema>

// ── Shapes ─────────────────────────────────────────────────────────────────

export const SHAPES = ["list", "grouped", "series", "table"] as const
export type Shape = (typeof SHAPES)[number]
/** Bumped when a shape's structure changes; saved widgets are checked against it. */
export const SHAPE_VERSION = 1

export type Row = Record<string, unknown>
export interface SeriesRow {
  bucket: string
  [metric: string]: string | number
}
export interface GroupedRow {
  key: string
  items: Row[]
}

export function shapeOf(transform: Transform | undefined): Exclude<Shape, "table"> {
  if (transform?.aggregate?.length) return "series" // without groupBy: one row, bucket "all"
  return transform?.groupBy ? "grouped" : "list"
}

/** Fields of the transform's output that props may reference — entity fields for list, key + item fields for grouped, bucket + metrics for series. */
export function outputFields(kindLike: KindLike, transform: Transform | undefined): FieldMeta[] {
  const kind = kindInfo(kindLike)
  const shape = shapeOf(transform)
  if (shape === "list") return kind.fields
  const t = transform!
  const key = t.groupBy ? fieldIn(kind, t.groupBy.field) : undefined
  const keyType: FieldMeta["type"] = t.groupBy?.bucket ? "date" : (key?.type ?? "string")
  if (shape === "grouped") return [{ name: "key", type: keyType, description: `Group key (${t.groupBy!.field})`, values: key?.values }, ...kind.fields]
  const bucket: FieldMeta = t.groupBy
    ? { name: "bucket", type: keyType, description: `Group key (${t.groupBy.field})`, values: key?.values }
    : { name: "bucket", type: "string", description: "Always 'all' (no groupBy: one row of totals)" }
  return [
    bucket,
    ...t.aggregate!.map((a): FieldMeta => {
      const src = a.field ? fieldIn(kind, a.field) : undefined
      return { name: a.as, type: a.op !== "count" && src?.type === "duration" ? "duration" : "number", description: `${a.op}${a.field ? ` of ${a.field}` : ""}` }
    }),
  ]
}

// ── Validation ─────────────────────────────────────────────────────────────

const ORDERED: FieldMeta["type"][] = ["number", "duration", "date"]
const NUMERIC: FieldMeta["type"][] = ["number", "duration"]

/** Human-readable problems with a source's range/transform for an entity kind; empty = valid. */
export function validateTransform(kindLike: KindLike, transform: Transform | undefined): string[] {
  if (!transform) return []
  const kind = kindInfo(kindLike)
  const errors: string[] = []
  const names = () => kind.fields.map((f) => f.name).join(", ")
  const field = (name: string, where: string) => {
    const f = fieldIn(kind, name)
    if (!f) errors.push(`${where}: unknown field '${name}' on ${kind.kind} (fields: ${names()})`)
    return f
  }
  const checkWhere = (list: Where[] | undefined, where: string) => {
    for (const w of list ?? []) {
      const f = field(w.field, where)
      if (!f) continue
      const isList = Array.isArray(w.value)
      if ((w.op === "in" || w.op === "nin") !== isList) errors.push(`${where}: '${w.op}' on '${w.field}' needs ${isList ? "a single value" : "a list value"}`)
      if (["lt", "lte", "gt", "gte"].includes(w.op) && !ORDERED.includes(f.type))
        errors.push(`${where}: '${w.op}' needs a number, duration or date field; '${w.field}' is ${f.type}`)
      if (f.type === "date" && typeof w.value === "string" && w.op !== "contains" && !TimeValueSchema.safeParse(w.value).success)
        errors.push(`${where}: '${w.value}' is not a date (ISO, 'now' or relative like '-3d')`)
      if (f.type === "enum" && f.values) {
        const bad = (isList ? (w.value as unknown[]) : [w.value]).filter((v) => !f.values!.includes(String(v)))
        if (bad.length && w.op !== "contains") errors.push(`${where}: '${w.field}' is one of ${f.values.join(", ")}; got ${bad.join(", ")}`)
      }
    }
  }
  checkWhere(transform.where, "transform.where")
  if (transform.groupBy) {
    const f = field(transform.groupBy.field, "transform.groupBy")
    if (f?.type === "date" && !transform.groupBy.bucket) errors.push(`transform.groupBy: '${f.name}' is a date — set bucket (${BUCKETS.join(" | ")})`)
    if (f && f.type !== "date" && transform.groupBy.bucket) errors.push(`transform.groupBy: bucket only applies to date fields; '${f.name}' is ${f.type}`)
  }
  const seen = new Set<string>()
  for (const a of transform.aggregate ?? []) {
    if (seen.has(a.as)) errors.push(`transform.aggregate: duplicate output '${a.as}'`)
    seen.add(a.as)
    if (a.as === "bucket") errors.push("transform.aggregate: 'bucket' is reserved for the group key")
    if (a.op === "count") {
      if (a.field) errors.push(`transform.aggregate '${a.as}': count takes no field`)
    } else if (!a.field) errors.push(`transform.aggregate '${a.as}': ${a.op} needs a field`)
    else {
      const f = field(a.field, `transform.aggregate '${a.as}'`)
      if (f && !NUMERIC.includes(f.type)) errors.push(`transform.aggregate '${a.as}': ${a.op} needs a number or duration field; '${a.field}' is ${f.type}`)
    }
    checkWhere(a.where, `transform.aggregate '${a.as}'.where`)
  }
  if (transform.sort && !errors.length) {
    const name = transform.sort.replace(/^-/, "")
    if (!outputFields(kind, transform).some((f) => f.name === name))
      errors.push(`transform.sort: '${name}' is not an output field (${outputFields(kind, transform).map((f) => f.name).join(", ")})`)
  }
  return errors
}

/** Problems with a source's range and transform; empty = valid. */
export function validateSource(kindLike: KindLike, source: { range?: Range; transform?: Transform }): string[] {
  const kind = kindInfo(kindLike)
  const errors: string[] = []
  if (source.range?.field) {
    const f = fieldIn(kind, source.range.field)
    if (!f) errors.push(`range.field: unknown field '${source.range.field}' on ${kind.kind}`)
    else if (f.type !== "date") errors.push(`range.field: '${f.name}' is ${f.type}, not a date`)
  }
  return [...errors, ...validateTransform(kind, source.transform)]
}

/** The date field a source's range (and fetch plan) applies to. */
export const rangeField = (kind: KindLike, range: Range | undefined) => range?.field ?? kindInfo(kind).timeField

/**
 * What a connector should fetch for a source: the time window — the range
 * narrowed by `where` conditions on the same field (createdAt lt '-3d' →
 * until = now − 3d) — and the order to page in. Oldest first when only an
 * upper bound exists or the list is sorted ascending by that field (and no
 * lower bound): with a page cap, paging newest-first would drop exactly the
 * rows the widget wants. Connectors push into the API what it supports; the
 * Portal filters afterwards anyway.
 */
export interface FetchPlan {
  range: { field: string; since?: string; until?: string }
  order: "asc" | "desc"
}

export function fetchPlan(kind: KindLike, source: { range?: Range; transform?: Transform }, now: number): FetchPlan {
  const field = rangeField(kind, source.range)
  const resolved = resolveRange(source.range, now)
  let since = resolved?.since ? Date.parse(resolved.since) : undefined
  let until = resolved?.until ? Date.parse(resolved.until) : undefined
  for (const w of source.transform?.where ?? []) {
    if (w.field !== field || typeof w.value !== "string") continue
    const t = resolveTime(w.value, now)
    if (w.op === "gt" || w.op === "gte" || w.op === "eq") since = since === undefined ? t : Math.max(since, t)
    if (w.op === "lt" || w.op === "lte" || w.op === "eq") until = until === undefined ? t : Math.min(until, t)
  }
  const ascending = source.transform?.sort === field && !source.transform.groupBy
  const order = since === undefined && (until !== undefined || ascending) ? "asc" : "desc"
  const iso = (t: number | undefined) => (t === undefined ? undefined : new Date(t).toISOString())
  return { range: { field, since: iso(since), until: iso(until) }, order }
}

// ── Execution ──────────────────────────────────────────────────────────────

function matches(row: Row, w: Where, meta: FieldMeta | undefined, now: number): boolean {
  const v = row[w.field]
  if (w.op === "ne") return !same(v, w.value)
  if (w.op === "nin") return !(w.value as unknown[]).some((x) => same(v, x))
  if (v === undefined || v === null) return false
  switch (w.op) {
    case "eq":
      return same(v, w.value)
    case "in":
      return (w.value as unknown[]).some((x) => same(v, x))
    case "contains":
      return String(v).toLowerCase().includes(String(w.value).toLowerCase())
    default: {
      const a = meta?.type === "date" ? Date.parse(String(v)) : Number(v)
      const b = meta?.type === "date" ? resolveTime(String(w.value), now) : Number(w.value)
      if (Number.isNaN(a) || Number.isNaN(b)) return false
      return w.op === "lt" ? a < b : w.op === "lte" ? a <= b : w.op === "gt" ? a > b : a >= b
    }
  }
}

const same = (a: unknown, b: unknown) => a === b || String(a) === String(b)

const DAY = UNIT_MS.d
function bucketStart(t: number, bucket: (typeof BUCKETS)[number]): number {
  switch (bucket) {
    case "hour":
      return t - (t % UNIT_MS.h)
    case "day":
      return startOfDay(t)
    case "week": {
      // ISO weeks start on Monday (1970-01-01 was a Thursday).
      const d = startOfDay(t)
      const dow = (new Date(d).getUTCDay() + 6) % 7
      return d - dow * DAY
    }
    case "month": {
      const d = new Date(t)
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)
    }
  }
}
function nextBucket(t: number, bucket: (typeof BUCKETS)[number]): number {
  if (bucket === "month") {
    const d = new Date(t)
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
  }
  return t + (bucket === "hour" ? UNIT_MS.h : bucket === "day" ? DAY : 7 * DAY)
}
const bucketLabel = (t: number, bucket: (typeof BUCKETS)[number]) => {
  const iso = new Date(t).toISOString()
  return bucket === "hour" ? `${iso.slice(0, 13)}:00:00Z` : iso.slice(0, 10)
}

function aggregate(rows: Row[], a: z.infer<typeof AggregateSchema>, kind: EntityKindInfo, now: number): number {
  const picked = a.where?.length ? rows.filter((r) => a.where!.every((w) => matches(r, w, fieldIn(kind, w.field), now))) : rows
  if (a.op === "count") return picked.length
  const values = picked.map((r) => Number(r[a.field!])).filter(Number.isFinite)
  if (!values.length) return 0
  switch (a.op) {
    case "sum":
      return values.reduce((s, v) => s + v, 0)
    case "avg":
      return Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 100) / 100
    case "min":
      return Math.min(...values)
    case "max":
      return Math.max(...values)
  }
}

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0
  if (a === undefined || a === null) return 1
  if (b === undefined || b === null) return -1
  if (typeof a === "number" && typeof b === "number") return a - b
  return String(a).localeCompare(String(b))
}

function sortRows<T extends Row>(rows: T[], sort: string): T[] {
  const desc = sort.startsWith("-")
  const key = sort.replace(/^-/, "")
  return [...rows].sort((x, y) => {
    const c = compare(x[key], y[key])
    // Missing values stay last in both directions.
    if (x[key] == null || y[key] == null) return c
    return desc ? -c : c
  })
}

export type TransformOutput =
  | { shape: "list"; rows: Row[] }
  | { shape: "grouped"; rows: GroupedRow[] }
  | { shape: "series"; rows: SeriesRow[] }

export interface TransformContext {
  kind: KindLike
  now: number
  /** Resolved range of the source — time buckets are filled across it. */
  range?: ResolvedRange
  /** Default sort for lists (newest first), e.g. '-createdAt'. */
  defaultSort?: string
}

/** Runs a (validated) transform over a source's records. */
export function applyTransform(data: Row[], transform: Transform | undefined, ctx: TransformContext): TransformOutput {
  const { now } = ctx
  const kind = kindInfo(ctx.kind)
  let rows = data
  if (transform?.where?.length) rows = rows.filter((r) => transform.where!.every((w) => matches(r, w, fieldIn(kind, w.field), now)))
  const shape = shapeOf(transform)

  if (shape === "series" && !transform?.groupBy) {
    // Totals: one row over every record (e.g. KPIs for stat-row).
    const row: SeriesRow = { bucket: "all" }
    for (const a of transform!.aggregate!) row[a.as] = aggregate(rows, a, kind, now)
    return { shape: "series", rows: [row] }
  }

  if (shape === "list" || !transform?.groupBy) {
    const sort = transform?.sort ?? ctx.defaultSort
    if (sort) rows = sortRows(rows, sort)
    return { shape: "list", rows: transform?.limit ? rows.slice(0, transform.limit) : rows }
  }

  const { field, bucket } = transform.groupBy
  const groups = new Map<string, Row[]>()
  const keyOf = (r: Row): string | undefined => {
    const v = r[field]
    if (v === undefined || v === null || v === "") return undefined
    if (!bucket) return String(v)
    const t = Date.parse(String(v))
    return Number.isNaN(t) ? undefined : bucketLabel(bucketStart(t, bucket), bucket)
  }
  for (const r of rows) {
    const k = keyOf(r)
    if (k === undefined) continue
    const list = groups.get(k)
    if (list) list.push(r)
    else groups.set(k, [r])
  }
  if (bucket && shape === "series") {
    // Fill empty buckets across the range (or the data's span) so charts don't skip days — series only; a grouped list shows groups that have items.
    const times = rows.map((r) => Date.parse(String(r[field]))).filter((t) => !Number.isNaN(t))
    const from = ctx.range?.since ? Date.parse(ctx.range.since) : times.length ? Math.min(...times) : undefined
    const to = ctx.range?.until ? Date.parse(ctx.range.until) : ctx.range?.since ? now : times.length ? Math.max(...times) : undefined
    if (from !== undefined && to !== undefined) {
      let guard = 0
      for (let t = bucketStart(from, bucket); t <= to && guard < 2000; t = nextBucket(t, bucket), guard++) {
        const k = bucketLabel(t, bucket)
        if (!groups.has(k)) groups.set(k, [])
      }
    }
  }

  const defaultSort = bucket ? "bucket" : shape === "series" ? `-${transform.aggregate![0]!.as}` : "key"
  const sort = transform.sort ?? defaultSort
  if (shape === "grouped") {
    let out: GroupedRow[] = [...groups].map(([key, items]) => ({ key, items: ctx.defaultSort ? sortRows(items, ctx.defaultSort) : items }))
    out = sortRows(out as unknown as Row[], sort === "bucket" ? "key" : sort) as unknown as GroupedRow[]
    return { shape, rows: transform.limit ? out.slice(0, transform.limit) : out }
  }
  let out: SeriesRow[] = [...groups].map(([key, items]) => {
    const row: SeriesRow = { bucket: key }
    for (const a of transform.aggregate!) row[a.as] = aggregate(items, a, kind, now)
    return row
  })
  out = sortRows(out, sort)
  return { shape, rows: transform.limit ? out.slice(0, transform.limit) : out }
}
