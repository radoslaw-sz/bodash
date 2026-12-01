import type { z } from "zod"
import type { EntityKind } from "./entities"
import type { Shape } from "./transform"

/**
 * Block = UI building piece (deployment list, pipeline runs, stat card…).
 * The manifest is framework-agnostic; the React component lives in
 * `@bodash/ui-blocks`.
 */
export interface BlockManifest<P extends z.ZodType = z.ZodType> {
  id: string
  title: string
  /** Written for the AI: when to use this block. */
  description: string
  /** Entity kinds the block can render. Empty = block needs no data source. */
  accepts: EntityKind[] | "any"
  /** Data shapes the block renders (derived from the source's transform). Default ["list"]. */
  shapes?: Shape[]
  props: P
  /** Fields of the data the (parsed) props point at, e.g. table columns — validated against the transform's output. */
  fieldRefs?: (props: z.output<P>) => string[]
  defaultWidth?: number
}

export const blockShapes = (m: Pick<BlockManifest, "shapes">): Shape[] => m.shapes ?? ["list"]
