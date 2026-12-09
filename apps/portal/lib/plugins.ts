import "server-only"
import { checkTemplate, disabledExtensionNote, entityKinds, Registry, registerExtensions, SANDBOX_BLOCK, SDK_VERSION, strictAccepts, type BlockMigrations, type Connector, type LoadedExtension, type WidgetCatalog } from "@bodash/core"
import { builtinBlocks, type BlockDefinition } from "@bodash/ui-blocks"
import { githubConnector } from "@bodash/connector-github"
import { vercelConnector } from "@bodash/connector-vercel"
import { sentryConnector } from "@bodash/connector-sentry"
import { gitlabConnector } from "@bodash/connector-gitlab"
import { awsConnector } from "@bodash/connector-aws"
import { supabaseConnector } from "@bodash/connector-supabase"
import { loadedExtensions } from "./extensions.gen"
import { loadRuntimeExtensions } from "./extensions-runtime"

/**
 * The single place where plugins are wired into the Portal.
 * Adding a connector = add a package under packages/connectors and register it here.
 */
export const connectors = new Registry<Connector>("connector").register(githubConnector, vercelConnector, supabaseConnector, sentryConnector, awsConnector, gitlabConnector)

export const blocks = new Registry<BlockDefinition>("block").register(...builtinBlocks)

/**
 * A runtime extension's view templates must fit the catalog before it is registered (an extension
 * built into the image is checked by lib/templates.test.ts instead): a template that does not would
 * show "Widget needs updating" right after a user adds it.
 */
function checkRuntimeTemplates(ext: LoadedExtension): string | undefined {
  if (ext.source !== "runtime") return undefined
  const own = new Map(ext.connectors.map((c) => [c.manifest.id, c]))
  const withExt = entityKinds([...connectors.list(), ...ext.connectors])
  const catalog = {
    connector: (id: string) => own.get(id) ?? connectors.get(id),
    block: (id: string) => blocks.get(id),
    entity: (kind: string) => withExt.get(kind),
    connectors: [...connectors.list(), ...ext.connectors],
  }
  const migrations: BlockMigrations = { connectorAliases: connectors.aliases(), promotions: [], known: (id) => blocks.get(id) !== undefined }
  for (const c of ext.connectors)
    for (const t of c.manifest.templates ?? []) {
      const errors = checkTemplate(t, catalog, migrations)
      if (errors.length) return `template "${t.id}" of ${c.manifest.id} does not fit this BoDash: ${errors.slice(0, 3).join("; ")}`
    }
  return undefined
}

/**
 * A customer's own connectors and blocks: built into this image (`lib/extensions.gen.ts`, from
 * BODASH_EXTENSIONS_DIR, a checkout) or loaded at start-up from a BoDash project's bundle
 * (BODASH_EXTENSIONS_PATH, `lib/extensions-runtime.ts`). One that does not fit this build (another SDK,
 * bad names, a collision, a template) is switched off with a reason instead of stopping the instance;
 * its views show "Widget needs updating".
 */
export const extensionReport = registerExtensions(connectors, blocks, [...loadedExtensions, ...loadRuntimeExtensions()], SDK_VERSION, { check: checkRuntimeTemplates })
for (const r of extensionReport)
  if (r.status === "disabled") console.error(`[bodash] extension "${r.namespace}" is switched off: ${r.reason}`)

/** Entity kinds: the built-in ones and those the registered connectors declare (`manifest.entities`). */
export const kinds = entityKinds(connectors.list())

/** What widgets are checked against (`checkCatalogWidget`); notes when an id belongs to a switched-off extension. */
export const widgetCatalog: WidgetCatalog = {
  connector: (id) => connectors.get(id),
  block: (id) => blocks.get(id),
  entity: (kind) => kinds.get(kind),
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
  // Every registered block: built-in ones and those of active extensions (a checkout can promote a sandbox block to its own catalog block).
  promotions: blocks.list().flatMap(({ manifest: m }) => (m.promotedFrom ? [{ to: m.id, ...m.promotedFrom, accepts: strictAccepts(m.props) }] : [])),
  known: (id) => blocks.get(id) !== undefined,
}

/** Whether widgets of this block may re-read their own inputs with another range (POST /api/blocks/query). */
export const canQuery = (block: string) => block === SANDBOX_BLOCK || blocks.get(block)?.manifest.query === true
