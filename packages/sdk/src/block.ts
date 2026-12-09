/**
 * Blocks: the contract a catalog block is written against. Identity at run time, all types — so it lives in the
 * SDK and the built-in blocks (`@bodash/ui-blocks`) import it from here, like a customer's block does.
 */
import type { BlockManifest, Entity, EntityKind, FieldMeta, Shape, Widget } from "@bodash/core"
import type { ReactNode } from "react"
import type { z } from "zod"

export interface BlockRenderProps<P, E extends Entity = Entity> {
  widget: Widget
  /** Entities (shape list); empty for other shapes. */
  data: E[]
  /** Data shape the source's transform produced. */
  shape: Shape
  /** The transform's output: entities for list, `{ bucket, [metric] }` for series, `{ key, items }` for grouped. */
  rows: Record<string, unknown>[]
  /** Fields of `rows` (types, enum values) — from the entity kind and the transform; formatters pick defaults from them. Absent in previews of built-in kinds. */
  fields?: FieldMeta[]
  props: P
  /** The source had more than was fetched: `data` is incomplete, counts over it are lower bounds. */
  truncated?: boolean
  /** Blocks with inputs (sandbox blocks, catalog blocks with `inputs`): the data of every input by name (main = `source`, others = `sources[name]`). */
  inputs?: Record<string, BlockInput>
  /** Where the widget is rendered (sandbox frames need it). */
  env?: BlockEnv
}

export interface BlockInput {
  rows: unknown[]
  shape: Exclude<Shape, "table">
  truncated?: boolean
  warnings?: string[]
}

export interface BlockEnv {
  /** Saved view the widget belongs to — sandbox frames and `useInputQuery` query its inputs through it. */
  viewId?: string
  /** How sandbox frames load: the runtime build and, optionally, a separate origin. Absent = frames are not rendered (previews, tests). */
  sandbox?: { runtimeHash: string; origin?: string }
}

export interface BlockDefinition<S extends z.ZodType = z.ZodType, E extends Entity = Entity> {
  manifest: BlockManifest<S>
  Component: (p: BlockRenderProps<z.output<S>, E>) => ReactNode
}

type EntityOf<K> = K extends EntityKind ? Extract<Entity, { kind: K }> : Entity

/** Typed helper: `data` is narrowed to the entity kinds the block accepts. */
export function defineBlock<S extends z.ZodType, const K extends EntityKind[] | "any">(def: {
  manifest: BlockManifest<S> & { accepts: K }
  Component: (p: BlockRenderProps<z.output<S>, K extends EntityKind[] ? EntityOf<K[number]> : Entity>) => ReactNode
}): BlockDefinition {
  return def as unknown as BlockDefinition
}
