import type { BlockManifest, Entity, EntityKind, Shape, Widget } from "@bodash/core"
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
  props: P
  /** The source had more than was fetched: `data` is incomplete, counts over it are lower bounds. */
  truncated?: boolean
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
