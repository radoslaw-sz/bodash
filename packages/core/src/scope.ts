import { z } from "zod"

/**
 * Scope = which things a data source reads from, as a map of dimensions
 * (design: docs/SCOPE.md). Each dimension is "*" or a list of value ids:
 *
 * - `repo` (shared): repositories found by discovery; every connector maps a
 *   repository onto its own terms through `bind.repo`.
 * - `connection`: connections (accounts) such as "github:default". Usually
 *   derived from the other values (each carries its connection); setting it
 *   only narrows what is already allowed.
 * - `<connector>:<name>` (native): declared by one connector — none yet.
 *
 * Within a dimension values are a union; dimensions intersect. A widget's
 * `source.scope` replaces the view's `scope` per dimension; a dimension set
 * nowhere is "*".
 */

export const DimensionScopeSchema = z.union([z.literal("*"), z.array(z.string().min(1)).min(1)])
export type DimensionScope = z.infer<typeof DimensionScopeSchema>

export const SHARED_DIMENSIONS = ["repo", "connection"] as const

/** Connector of a native dimension key ('github:workflow' → 'github'); undefined for shared dimensions. */
export const connectorOfDimension = (key: string) => (key.includes(":") ? key.split(":")[0] : undefined)

export const ScopeSchema = z
  .object({
    repo: DimensionScopeSchema.optional().describe("Repositories: '*' (every scanned repository that uses the connector) or repository ids from list_repositories"),
    connection: DimensionScopeSchema.optional().describe("Connections (accounts), e.g. 'github:default'. Usually omitted — each repository already says which connection it uses; set it only to narrow."),
  })
  .catchall(DimensionScopeSchema)
  .describe("Which things to read from, per dimension; omitted dimensions = '*'")

export type Scope = z.infer<typeof ScopeSchema>

/** The value of one dimension ('*' when it is not set). */
export const dimensionOf = (scope: Scope | undefined, dimension: string): DimensionScope => scope?.[dimension] ?? "*"

/** A widget's scope: its own dimensions replace the view's, per dimension. */
export function effectiveScope(source: Scope | undefined, view: Scope | undefined): Scope {
  const merged: Scope = {}
  for (const s of [view, source]) for (const [k, v] of Object.entries(s ?? {})) if (v !== undefined) merged[k] = v
  return merged
}

/** Drops "*" and empty dimensions; `undefined` when nothing narrows (= everything). */
export function normalizeScope(scope: Scope | undefined): Scope | undefined {
  const out: Scope = {}
  for (const [k, v] of Object.entries(scope ?? {})) if (v && v !== "*" && v.length) out[k] = v
  return Object.keys(out).length ? out : undefined
}

/** Order-insensitive identity of a scope ("*" and omitted dimensions are the same). */
export function scopeKey(scope: Scope | undefined): string {
  const n = normalizeScope(scope)
  if (!n) return "*"
  return Object.keys(n)
    .sort()
    .map((k) => `${k}=${[...(n[k] as string[])].sort().join(",")}`)
    .join(";")
}

/** Scopes saved before dimensions: `{ repos }` → `{ repo }`. */
export function migrateScope(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || !("repos" in raw)) return raw
  const { repos, ...rest } = raw as { repos?: unknown }
  return repos === undefined || "repo" in rest ? rest : { ...rest, repo: repos }
}

/** One dimension as a picker shows it: its values for a view (repositories, connections…). */
export interface ScopeDimensionChoice {
  id: string
  label: string
  /** Pickers reload the values when these dimensions change (cascade). */
  dependsOn?: string[]
  /** Label of the "everything" row, e.g. "All repositories". */
  allLabel: string
  values: { id: string; name: string; /** Short note, e.g. "uses GitHub". */ hint?: string }[]
}

/** A picker shows a dimension only when there is something to choose. */
export const isChoosable = (d: ScopeDimensionChoice) => d.values.length >= 2
