import { disabledExtensionNote, Registry, registerExtensions, SANDBOX_BLOCK, SDK_VERSION, strictAccepts, type BlockMigrations, type Connector, type WidgetCatalog } from "@bodash/core"
import { builtinBlocks, type BlockDefinition } from "@bodash/ui-blocks"
import { githubConnector } from "@bodash/connector-github"
import { vercelConnector } from "@bodash/connector-vercel"
import { sentryConnector } from "@bodash/connector-sentry"
import { gitlabConnector } from "@bodash/connector-gitlab"
import { awsConnector } from "@bodash/connector-aws"
import { supabaseConnector } from "@bodash/connector-supabase"
import { loadedExtensions } from "./extensions.gen"

/**
 * The single place where plugins are wired into the Portal.
 * Adding a connector = add a package under packages/connectors and register it here.
 */
export const connectors = new Registry<Connector>("connector").register(githubConnector, vercelConnector, supabaseConnector, sentryConnector, awsConnector, gitlabConnector)

export const blocks = new Registry<BlockDefinition>("block").register(...builtinBlocks)

/**
 * A customer's own connectors and blocks, built into this image (`lib/extensions.gen.ts`, from
 * BODASH_EXTENSIONS_DIR). One that does not fit this build (another SDK, bad names, a collision)
 * is switched off with a reason instead of stopping the instance; its views show "Widget needs updating".
 */
export const extensionReport = registerExtensions(connectors, blocks, loadedExtensions, SDK_VERSION)
for (const r of extensionReport)
  if (r.status === "disabled") console.error(`[bodash] extension "${r.namespace}" is switched off: ${r.reason}`)

/** What widgets are checked against (`checkCatalogWidget`); notes when an id belongs to a switched-off extension. */
export const widgetCatalog: WidgetCatalog = {
  connector: (id) => connectors.get(id),
  block: (id) => blocks.get(id),
  note: (id) => {
    const note = disabledExtensionNote(id, extensionReport)
    return note ? ` (${note})` : ""
  },
}

/**
 * Promoted sandbox blocks, from the catalog's `promotedFrom` (code, not data):
 * every store migrates views with it on read and save, and so does
 * validateView (and the renamed connectors' ids, `manifest.renamedFrom`). A block missing from this build (a reverted promotion)
 * switches its widgets back to the sandbox version they keep as `origin`.
 */
export const blockMigrations: BlockMigrations = {
  connectorAliases: connectors.aliases(),
  promotions: builtinBlocks.flatMap(({ manifest: m }) => (m.promotedFrom ? [{ to: m.id, ...m.promotedFrom, accepts: strictAccepts(m.props) }] : [])),
  known: (id) => blocks.get(id) !== undefined,
}

/** Whether widgets of this block may re-read their own inputs with another range (POST /api/blocks/query). */
export const canQuery = (block: string) => block === SANDBOX_BLOCK || blocks.get(block)?.manifest.query === true
