import { z } from "zod"
import { stableKey } from "./cache-policy"
import { ID_SEGMENT } from "./registry"
import {
  CommitSchema,
  DeploymentSchema,
  ErrorSchema,
  IssueSchema,
  MonitorSchema,
  PipelineRunSchema,
  ProjectSchema,
  PullRequestSchema,
  type EntityKind,
} from "./entities"

/**
 * Field metadata per entity kind, derived from the entity zod schemas
 * (annotated with `x-field` / descriptions in entities.ts). Transforms are
 * validated against it, formatters pick defaults from it and the create-view
 * prompt lists it, so the AI knows which fields exist.
 */

export const FIELD_TYPES = ["string", "number", "date", "enum", "url", "user", "duration"] as const
export type FieldType = (typeof FIELD_TYPES)[number]

export interface FieldMeta {
  name: string
  type: FieldType
  description?: string
  /** Allowed values of an `enum` field. */
  values?: string[]
  optional?: boolean
}

const SCHEMAS: Record<EntityKind, z.ZodObject> = {
  commit: CommitSchema,
  "pull-request": PullRequestSchema,
  "pipeline-run": PipelineRunSchema,
  deployment: DeploymentSchema,
  project: ProjectSchema,
  issue: IssueSchema,
  error: ErrorSchema,
  monitor: MonitorSchema,
}

/** Not addressable by transforms: the discriminator, Portal bookkeeping and list-valued fields. */
const HIDDEN = new Set(["kind", "origin", "refs"])

type Meta = { "x-field"?: FieldType; description?: string }

function describeField(name: string, schema: z.ZodType): FieldMeta {
  let s = schema
  let optional = false
  let meta: Meta = { ...(s.meta() as Meta | undefined) }
  // Unwrap optional / default, collecting metadata set on either layer.
  for (;;) {
    const def = (s as unknown as { _zod: { def: { type: string; innerType?: z.ZodType } } })._zod.def
    if ((def.type === "optional" || def.type === "default") && def.innerType) {
      optional ||= def.type === "optional"
      s = def.innerType
      meta = { ...(s.meta() as Meta | undefined), ...meta }
    } else break
  }
  const description = meta.description ?? s.description
  if (s instanceof z.ZodEnum) return { name, type: "enum", description, values: s.options.map(String), optional }
  const type: FieldType = meta["x-field"] ?? (s instanceof z.ZodNumber ? "number" : "string")
  return { name, type, description, optional }
}

const cache = new Map<EntityKind, FieldMeta[]>()

/** Fields of an entity kind that specs may reference (where, groupBy, sort, columns…). */
export function fieldsOf(kind: EntityKind): FieldMeta[] {
  let fields = cache.get(kind)
  if (!fields) {
    fields = Object.entries(SCHEMAS[kind].shape)
      .filter(([name]) => !HIDDEN.has(name))
      .map(([name, schema]) => describeField(name, schema as z.ZodType))
    cache.set(kind, fields)
  }
  return fields
}

export function fieldOf(kind: EntityKind, name: string): FieldMeta | undefined {
  return fieldsOf(kind).find((f) => f.name === name)
}

/** Field lists for every entity kind — for the catalog and prompts. */
export function allFields(): Record<EntityKind, FieldMeta[]> {
  return Object.fromEntries(Object.keys(SCHEMAS).map((k) => [k, fieldsOf(k as EntityKind)])) as Record<EntityKind, FieldMeta[]>
}

/** The time field an entity kind is ordered and ranged by. */
export const TIME_FIELD: Record<EntityKind, string> = {
  commit: "timestamp",
  "pull-request": "createdAt",
  "pipeline-run": "startedAt",
  deployment: "createdAt",
  project: "updatedAt",
  issue: "updatedAt",
  error: "lastSeen",
  monitor: "lastCheckedAt",
}

// ── Entity kinds: built-in and declared ────────────────────────────────────

/**
 * An entity kind a connector of a customer's extension declares, as plain data
 * (a runtime bundle carries its own zod, so no schemas): `kind` is
 * `<namespace>.<name>`, `fields` the record's own fields (the common ones —
 * `id`, `provider`, `url`, `refs` — come with every kind), `timeField` the date
 * field ranges and the default order use.
 */
export interface EntityKindDeclaration {
  kind: string
  title: string
  /** For the AI: what one record is. */
  description: string
  fields: FieldMeta[]
  timeField: string
}

/** What transforms, widget checks, formatters and prompts know about an entity kind. */
export interface EntityKindInfo {
  kind: string
  /** Every field a spec may reference (common ones included). */
  fields: FieldMeta[]
  /** Date field the range and the default order use. */
  timeField: string
  title?: string
  description?: string
  /** The connector that declared it (absent: built in). */
  declaredBy?: string
  /** Fingerprint of the declaration — part of cache keys, so rows checked against an older one are not served. */
  hash: string
}

export interface EntityKinds {
  get(kind: string): EntityKindInfo | undefined
  all(): EntityKindInfo[]
}

/** A built-in kind's name, or what a kind is known by. */
export type KindLike = EntityKind | EntityKindInfo

/** Fields every record carries besides the declared ones; never declared. `origin` is set by BoDash after fetching. */
export const COMMON_FIELD_NAMES = ["id", "provider", "url", "refs", "origin", "kind"] as const
export const ENTITY_DECLARATION_LIMITS = { fields: 30, description: 160, enumValues: 20 } as const

const FIELD_NAME = /^[a-zA-Z][a-zA-Z0-9_]*$/

/** FNV-1a (32-bit, hex) of a string. */
function fnv(text: string): string {
  let h = 0x811c9dc5
  for (const ch of text) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, "0")
}

export const isBuiltinKind = (kind: string): kind is EntityKind => Object.hasOwn(SCHEMAS, kind)

const builtinCache = new Map<EntityKind, EntityKindInfo>()
export function builtinKind(kind: EntityKind): EntityKindInfo {
  let info = builtinCache.get(kind)
  if (!info) {
    info = { kind, fields: fieldsOf(kind), timeField: TIME_FIELD[kind], hash: "builtin" }
    builtinCache.set(kind, info)
  }
  return info
}

/** The common fields (`id`, `provider`, `url`) as a declared kind gets them. */
const commonFields = () => fieldsOf("commit").filter((f) => (COMMON_FIELD_NAMES as readonly string[]).includes(f.name))

export function declaredKind(decl: EntityKindDeclaration, declaredBy?: string): EntityKindInfo {
  return {
    kind: decl.kind,
    fields: [...commonFields(), ...decl.fields],
    timeField: decl.timeField,
    title: decl.title,
    description: decl.description,
    ...(declaredBy && { declaredBy }),
    hash: fnv(stableKey(decl)),
  }
}

/** A kind by name (built-in only) or as given. */
export function kindInfo(kind: KindLike): EntityKindInfo {
  if (typeof kind !== "string") return kind
  if (!isBuiltinKind(kind)) throw new Error(`Unknown entity kind "${kind}"`)
  return builtinKind(kind)
}

/** Built-in kinds plus the ones the given connectors declare (`manifest.entities`). Declarations are assumed checked (`checkEntityDeclaration`). */
export function entityKinds(connectors: readonly { manifest: { id: string; entities?: readonly EntityKindDeclaration[] } }[] = []): EntityKinds {
  const map = new Map<string, EntityKindInfo>(Object.keys(SCHEMAS).map((k) => [k, builtinKind(k as EntityKind)]))
  for (const c of connectors) for (const d of c.manifest.entities ?? []) if (!map.has(d.kind)) map.set(d.kind, declaredKind(d, c.manifest.id))
  return { get: (kind) => map.get(kind), all: () => [...map.values()] }
}

/**
 * Problems with a declared entity kind of the extension `namespace`; empty =
 * valid. Plain-data checks only: the kind's name, its fields (names, types,
 * enum values, descriptions — number fields say their unit), the limits that
 * keep prompts small, and a required date `timeField`.
 */
export function checkEntityDeclaration(decl: unknown, namespace: string): string[] {
  const d = decl as Partial<EntityKindDeclaration> | undefined
  if (!d || typeof d !== "object") return ["entity declaration must be an object"]
  const kind = typeof d.kind === "string" ? d.kind : ""
  const at = `entity "${kind || "?"}"`
  const errors: string[] = []
  const name = kind.slice(namespace.length + 1)
  if (!kind.startsWith(`${namespace}.`) || !ID_SEGMENT.test(name)) errors.push(`${at}: must be named "${namespace}.<name>" (lowercase letters, digits and dashes after the dot)`)
  if (isBuiltinKind(kind)) errors.push(`${at}: is a built-in kind`)
  if (typeof d.title !== "string" || !d.title) errors.push(`${at}: needs a title`)
  if (typeof d.description !== "string" || !d.description) errors.push(`${at}: needs a description (what one record is)`)
  if (!Array.isArray(d.fields) || !d.fields.length) return [...errors, `${at}: needs fields`]
  if (d.fields.length > ENTITY_DECLARATION_LIMITS.fields) errors.push(`${at}: ${d.fields.length} fields — at most ${ENTITY_DECLARATION_LIMITS.fields}`)
  const seen = new Set<string>()
  for (const f of d.fields as Partial<FieldMeta>[]) {
    const fname = typeof f?.name === "string" ? f.name : ""
    const fat = `${at} field "${fname || "?"}"`
    if (!FIELD_NAME.test(fname)) errors.push(`${fat}: name must be an identifier (letters, digits, _)`)
    if ((COMMON_FIELD_NAMES as readonly string[]).includes(fname)) errors.push(`${fat}: every kind has it already (${COMMON_FIELD_NAMES.join(", ")}) — do not declare it`)
    if (seen.has(fname)) errors.push(`${fat}: declared twice`)
    seen.add(fname)
    if (!FIELD_TYPES.includes(f.type as FieldType)) errors.push(`${fat}: type must be one of ${FIELD_TYPES.join(", ")}`)
    if (f.description !== undefined && (typeof f.description !== "string" || f.description.length > ENTITY_DECLARATION_LIMITS.description))
      errors.push(`${fat}: description must be a string of at most ${ENTITY_DECLARATION_LIMITS.description} characters`)
    if (f.type === "number" && !f.description) errors.push(`${fat}: number fields need a description that names the unit (e.g. "Cost, USD")`)
    if (f.type === "enum") {
      if (!Array.isArray(f.values) || !f.values.length || !f.values.every((v) => typeof v === "string")) errors.push(`${fat}: enum fields need values (strings)`)
      else if (f.values.length > ENTITY_DECLARATION_LIMITS.enumValues) errors.push(`${fat}: ${f.values.length} values — at most ${ENTITY_DECLARATION_LIMITS.enumValues}`)
    } else if (f.values !== undefined) errors.push(`${fat}: values are for enum fields only`)
  }
  const time = (d.fields as Partial<FieldMeta>[]).find((f) => f?.name === d.timeField)
  if (typeof d.timeField !== "string" || !time) errors.push(`${at}: timeField must name one of its fields`)
  else if (time.type !== "date") errors.push(`${at}: timeField "${d.timeField}" must be a date field`)
  else if (time.optional) errors.push(`${at}: timeField "${d.timeField}" must not be optional`)
  return errors
}

/** JSON schema of a kind's records (for the catalog). */
export function kindJsonSchema(info: EntityKindInfo): Record<string, unknown> {
  const prop = (f: FieldMeta): Record<string, unknown> => {
    const base = f.description ? { description: f.description } : {}
    if (f.type === "enum") return { type: "string", enum: f.values ?? [], ...base }
    if (f.type === "number" || f.type === "duration") return { type: "number", ...base }
    if (f.type === "date") return { type: "string", format: "date-time", ...base }
    if (f.type === "url") return { type: "string", format: "uri", ...base }
    return { type: "string", ...base }
  }
  return {
    title: info.title ?? info.kind,
    ...(info.description && { description: info.description }),
    type: "object",
    properties: {
      kind: { const: info.kind },
      refs: { type: "array", items: { type: "string" } },
      ...Object.fromEntries(info.fields.map((f) => [f.name, prop(f)])),
    },
    required: ["kind", ...info.fields.filter((f) => !f.optional && f.name !== "url").map((f) => f.name)],
  }
}
