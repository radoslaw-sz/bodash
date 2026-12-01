import type { z } from "zod"
import type { EntityKind } from "./entities"
import type { Shape } from "./transform"
import { MAIN_INPUT } from "./sandbox-limits"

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
  /**
   * Sample renders: props + a few rows of data. They drive the block's
   * snapshot tests, its preview in the catalog and the example the AI sees.
   * At least one is required.
   */
  examples: BlockExample[]
  /**
   * Fields of the data the (parsed) props point at, e.g. table columns —
   * validated against the transform's output. A string names a field of
   * `main`; `{ input, field }` one of another declared input.
   */
  fieldRefs?: (props: z.output<P>) => BlockFieldRef[]
  defaultWidth?: number
  /**
   * Named data inputs, for blocks that read more than one source (`main` =
   * the widget's `source`, others = `widget.sources[name]`). Omitted = one
   * input, `main`, with the block's `shapes`.
   */
  inputs?: Record<string, BlockInputSpec>
  /**
   * The block may re-read one of its widget's own inputs with another range
   * (≤ 90 days) from the browser, through `useInputQuery` → POST /api/blocks/query.
   */
  query?: true
  /**
   * This block is the catalog version of a sandbox block: widgets pinned to
   * one of `versions` (with props the block accepts as they are) switch to it
   * on read and on save, keeping `origin` so a revert can switch them back.
   */
  promotedFrom?: { blockId: string; versions: number[] }
}

export type BlockFieldRef = string | { input: string; field: string }

export interface BlockInputSpec {
  shapes: Exclude<Shape, "table">[]
  description?: string
}

/** Field names per input that a block's (parsed) props point at. */
export function blockFieldRefs(refs: BlockFieldRef[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const ref of refs) {
    const [input, field] = typeof ref === "string" ? [MAIN_INPUT, ref] : [ref.input, ref.field]
    out.set(input, [...new Set([...(out.get(input) ?? []), field])])
  }
  return out
}

/** The inputs a block reads: its declared `inputs`, or `main` with its `shapes`. */
export function blockInputs(m: Pick<BlockManifest, "inputs" | "shapes">): Record<string, BlockInputSpec> {
  return m.inputs ?? { [MAIN_INPUT]: { shapes: blockShapes(m).filter((s): s is Exclude<Shape, "table"> => s !== "table") } }
}

export const blockShapes = (m: Pick<BlockManifest, "shapes">): Shape[] => m.shapes ?? ["list"]

/** One sample render of a block: what the widget's props and its (already transformed) data look like. */
export interface BlockExample {
  name: string
  /** Widget props as the AI would write them (block defaults apply). */
  props: Record<string, unknown>
  /** Shape of `rows`; default "list" (rows are entities). */
  shape?: Shape
  rows: Record<string, unknown>[]
  truncated?: boolean
  /** For blocks with `inputs`: rows per input other than main (main = `rows`). */
  inputs?: Record<string, { shape?: Shape; rows: Record<string, unknown>[] }>
}

/** An example's data per input, as a block receives it: main = `rows` (+ `shape`), others from `inputs`. */
export function exampleInputs(e: BlockExample): Record<string, { rows: Record<string, unknown>[]; shape: Exclude<Shape, "table"> }> {
  const shape = (s?: Shape) => (s && s !== "table" ? s : "list")
  return {
    [MAIN_INPUT]: { rows: e.rows, shape: shape(e.shape) },
    ...Object.fromEntries(Object.entries(e.inputs ?? {}).map(([name, i]) => [name, { rows: i.rows, shape: shape(i.shape) }])),
  }
}
