import type { EntityKindInfo, FieldMeta } from "./fields"

/**
 * Records a connector returned, against their entity kind — one checker for
 * built-in and declared kinds, on `FieldMeta` (not zod), so both behave alike.
 *
 * - `strict` (building a connector, its tests, a live sample in `bodash dev`):
 *   every mismatch is an error naming the record and the field.
 * - `lenient` (serving data): a value of the wrong type is dropped (the field
 *   is then missing) and the record kept, so counts stay right; an enum value
 *   outside the list is kept and reported; a record without `id` or a valid
 *   time field is dropped (it cannot be ranged or ordered) and counted;
 *   undeclared fields are removed.
 */

/** Fields a record may carry without declaring them. Not `origin`: BoDash sets it after the fetch, a connector never returns it. */
const UNDECLARED_OK = new Set(["id", "provider", "url", "refs", "kind"])

/** ISO 8601: a day, or a time with a zone (Z or ±hh:mm). A time without a zone is refused — whose time would it be? */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/

export const isIsoDate = (v: unknown): v is string => typeof v === "string" && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v))

export interface InvalidData {
  /** Records dropped: no id, or no valid time field. */
  records: number
  /** Values dropped per field (wrong type). */
  fields: Record<string, number>
}

export interface RowCheck<T = Record<string, unknown>> {
  rows: T[]
  /** Lenient: what was dropped (absent when nothing was). */
  invalid?: InvalidData
  /** Enum values outside the declared list, per field (kept in lenient mode). */
  unknownEnum: Record<string, string[]>
  /** Strict: every mismatch, as `record 3 (id "x"): field "y" …`. */
  errors: string[]
}

/** Why a value does not fit its field, or undefined when it does (enum values outside the list fit here; they are reported separately). */
function typeProblem(v: unknown, f: FieldMeta): string | undefined {
  switch (f.type) {
    case "number":
    case "duration":
      return typeof v === "number" && Number.isFinite(v) ? undefined : `must be a finite number${f.type === "duration" ? " (seconds)" : ""}`
    case "date":
      return isIsoDate(v) ? undefined : "must be an ISO 8601 date with a zone (e.g. 2026-12-09T10:00:00Z) or a day (2026-12-09)"
    default:
      return typeof v === "string" ? undefined : "must be a string"
  }
}

const show = (v: unknown) => {
  const s = JSON.stringify(v)
  return s === undefined ? String(v) : s.length > 60 ? `${s.slice(0, 57)}...` : s
}

export function checkRows(rows: readonly unknown[], kind: EntityKindInfo, mode: "strict" | "lenient"): RowCheck {
  const fields = new Map(kind.fields.map((f) => [f.name, f]))
  const out: Record<string, unknown>[] = []
  const errors: string[] = []
  const unknownEnum: Record<string, Set<string>> = {}
  const invalid: InvalidData = { records: 0, fields: {} }
  const dropValue = (name: string) => (invalid.fields[name] = (invalid.fields[name] ?? 0) + 1)

  rows.forEach((raw, i) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      errors.push(`record ${i}: not an object`)
      invalid.records++
      return
    }
    const src = raw as Record<string, unknown>
    const at = `record ${i}${typeof src.id === "string" ? ` (id ${show(src.id)})` : ""}`
    const row: Record<string, unknown> = {}

    if (src.kind !== kind.kind) errors.push(`${at}: kind is ${show(src.kind)}, the resource maps to "${kind.kind}"`)
    row.kind = kind.kind
    if (src.refs !== undefined) {
      if (Array.isArray(src.refs) && src.refs.every((r) => typeof r === "string")) row.refs = src.refs
      else {
        errors.push(`${at}: refs must be a list of strings`)
        dropValue("refs")
      }
    }
    if ("origin" in src) errors.push(`${at}: origin is set by BoDash after the fetch — do not return it`)

    for (const [name, v] of Object.entries(src)) {
      if (name === "kind" || name === "refs" || name === "origin") continue
      const f = fields.get(name)
      if (!f) {
        if (!UNDECLARED_OK.has(name)) errors.push(`${at}: field "${name}" is not declared by ${kind.kind} — map it onto a declared field or leave it out`)
        continue
      }
      if (v === undefined || v === null) continue
      const problem = typeProblem(v, f)
      if (problem) {
        errors.push(`${at}: field "${name}" ${problem}, got ${show(v)}`)
        dropValue(name)
        continue
      }
      if (f.type === "enum" && f.values && !f.values.includes(v as string)) {
        errors.push(`${at}: field "${name}" is one of ${f.values.join(", ")}, got ${show(v)}`)
        ;(unknownEnum[name] ??= new Set()).add(v as string)
      }
      row[name] = v
    }
    for (const f of kind.fields) if (!f.optional && (src[f.name] === undefined || src[f.name] === null)) errors.push(`${at}: required field "${f.name}" is missing`)

    if (typeof row.id !== "string" || !row.id || row[kind.timeField] === undefined) {
      invalid.records++
      return
    }
    out.push(row)
  })

  const enums = Object.fromEntries(Object.entries(unknownEnum).map(([k, v]) => [k, [...v]]))
  const dropped = invalid.records > 0 || Object.keys(invalid.fields).length > 0
  return { rows: out, ...(dropped && { invalid }), unknownEnum: enums, errors: mode === "strict" ? errors : [] }
}

/** Adds one check's drops to a running total. */
export function mergeInvalid(a: InvalidData | undefined, b: InvalidData | undefined): InvalidData | undefined {
  if (!a) return b
  if (!b) return a
  const fields = { ...a.fields }
  for (const [k, n] of Object.entries(b.fields)) fields[k] = (fields[k] ?? 0) + n
  return { records: a.records + b.records, fields }
}

/** One sentence for a data warning. */
export function describeInvalid(invalid: InvalidData | undefined, unknownEnum: Record<string, string[]> = {}): string | undefined {
  const parts: string[] = []
  if (invalid?.records) parts.push(`${invalid.records} record${invalid.records === 1 ? "" : "s"} dropped (no id or no valid time)`)
  for (const [f, n] of Object.entries(invalid?.fields ?? {})) parts.push(`${f}: ${n} value${n === 1 ? "" : "s"} of the wrong type`)
  for (const [f, values] of Object.entries(unknownEnum)) if (values.length) parts.push(`unknown ${f} values: ${values.slice(0, 5).map((v) => `"${v}"`).join(", ")}`)
  return parts.length ? `Some data does not match the schema — ${parts.join("; ")}` : undefined
}
