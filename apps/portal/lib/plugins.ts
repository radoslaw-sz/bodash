import { Registry, SANDBOX_BLOCK, strictAccepts, type BlockMigrations, type Connector } from "@bodash/core"
import { builtinBlocks, type BlockDefinition } from "@bodash/ui-blocks"
import { githubConnector } from "@bodash/connector-github"
import { vercelConnector } from "@bodash/connector-vercel"

/**
 * The single place where plugins are wired into the Portal.
 * Adding a connector = add a package under packages/connectors and register it here.
 */
export const connectors = new Registry<Connector>("connector").register(githubConnector, vercelConnector)

export const blocks = new Registry<BlockDefinition>("block").register(...builtinBlocks)

/**
 * Promoted sandbox blocks, from the catalog's `promotedFrom` (code, not data):
 * every store migrates views with it on read and save, and so does
 * validateView. A block missing from this build (a reverted promotion)
 * switches its widgets back to the sandbox version they keep as `origin`.
 */
export const blockMigrations: BlockMigrations = {
  promotions: builtinBlocks.flatMap(({ manifest: m }) => (m.promotedFrom ? [{ to: m.id, ...m.promotedFrom, accepts: strictAccepts(m.props) }] : [])),
  known: (id) => blocks.get(id) !== undefined,
}

/** Whether widgets of this block may re-read their own inputs with another range (POST /api/blocks/query). */
export const canQuery = (block: string) => block === SANDBOX_BLOCK || blocks.get(block)?.manifest.query === true
