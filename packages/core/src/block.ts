import type { z } from "zod"
import type { EntityKind } from "./entities"

/**
 * Block = UI building piece (deployment list, pipeline runs, stat card…).
 * The manifest is framework-agnostic; the React component lives in
 * `@devportal/ui-blocks`.
 */
export interface BlockManifest<P extends z.ZodType = z.ZodType> {
  id: string
  title: string
  /** Written for the AI: when to use this block. */
  description: string
  /** Entity kinds the block can render. Empty = block needs no data source. */
  accepts: EntityKind[] | "any"
  props: P
  defaultWidth?: number
}
