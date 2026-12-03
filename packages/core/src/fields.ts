import { z } from "zod"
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
