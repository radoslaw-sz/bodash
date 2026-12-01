import "server-only"
import type { Widget } from "@bodash/core"
import type { BlockInput } from "@bodash/ui-blocks"
import { blocks } from "./plugins"
import { getSandboxBlockStore } from "./sandbox"

/** One example of a promoted sandbox version, ready to render twice: in its frame and as the catalog block. */
export interface PromotionPair {
  version: number
  example: string
  /** The sandbox widget as views had it. */
  sandbox: Widget
  /** The same widget after the promotion: the catalog block, the same props. */
  catalog: Widget
  inputs: Record<string, BlockInput>
  /** The version is gone from the store (only its number is known). */
  missing?: boolean
}

/**
 * Sandbox vs catalog, for the review of a promotion (`/catalog/<id>/promotion`,
 * scripts/promotion-shots.mjs): every example of every version the catalog
 * block's `promotedFrom` covers, with the same props and rows on both sides.
 * Undefined when the block is not a promotion.
 */
export async function promotionPairs(blockId: string): Promise<{ from: string; pairs: PromotionPair[] } | undefined> {
  const block = blocks.get(blockId)
  const from = block?.manifest.promotedFrom
  if (!block || !from) return undefined
  const store = getSandboxBlockStore()
  const pairs = await Promise.all(
    from.versions.map(async (version): Promise<PromotionPair[]> => {
      const v = await store.get(from.blockId, version)
      if (!v) return [{ version, example: "—", sandbox: { id: "missing", block: "sandbox" }, catalog: { id: "missing", block: blockId }, inputs: {}, missing: true }]
      return v.examples.map((ex, i) => {
        const id = `v${version}-${i}`
        const inputs = Object.fromEntries(Object.entries(ex.inputs).map(([name, input]) => [name, { rows: input.rows, shape: input.shape ?? "list" }])) as Record<string, BlockInput>
        return {
          version,
          example: ex.name,
          sandbox: { id: `sandbox-${id}`, block: "sandbox", props: { blockId: from.blockId, version, props: ex.props } },
          catalog: { id: `catalog-${id}`, block: blockId, props: ex.props, origin: { blockId: from.blockId, version } },
          inputs,
        }
      })
    }),
  )
  return { from: from.blockId, pairs: pairs.flat() }
}
