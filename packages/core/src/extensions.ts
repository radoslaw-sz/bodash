import type { BlockDefinitionLike } from "./extensions-types"
import type { Connector } from "./connector"
import { Registry } from "./registry"
import { sdkSatisfies } from "./sdk-version"

/**
 * A customer's extension: the connectors and catalog blocks of one
 * namespace, built against the SDK (docs/DEPLOY.md). `bodash.ext.json`
 * (`{ "sdk": "^1", "namespace": "acme" }`) says which SDK it was written
 * for. Registering is all-or-nothing per extension, and a bad extension
 * never takes the instance down: it is switched off and the report says why
 * (shown in the catalog and by /api/health), and the views that use it show
 * "Widget needs updating" until it is back.
 */
export interface ExtensionManifest {
  namespace: string
  /** Range of SDK versions the extension was written for, e.g. "^1". */
  sdk: string
}

export interface LoadedExtension {
  manifest: ExtensionManifest
  connectors: Connector[]
  blocks: BlockDefinitionLike[]
}

export interface ExtensionReport {
  namespace: string
  status: "active" | "disabled"
  sdk: string
  /** Why it is disabled. */
  reason?: string
  connectors: string[]
  blocks: string[]
}

export function registerExtensions<B extends BlockDefinitionLike>(
  connectors: Registry<Connector>,
  blocks: Registry<B>,
  extensions: readonly LoadedExtension[],
  sdkVersion: string,
): ExtensionReport[] {
  return extensions.map((ext) => {
    const { namespace, sdk } = ext.manifest
    const base = { namespace, sdk, connectors: ext.connectors.map((c) => c.manifest.id), blocks: ext.blocks.map((b) => b.manifest.id) }
    const disabled = (reason: string): ExtensionReport => ({ ...base, status: "disabled", reason })
    try {
      if (!sdkSatisfies(sdk, sdkVersion)) return disabled(`written for SDK ${sdk}, this BoDash provides ${sdkVersion}`)
    } catch (e) {
      return disabled(`invalid "sdk" range in bodash.ext.json: ${(e as Error).message}`)
    }
    // Check everything (names against the namespace, collisions with what is registered) before registering anything, so a failure half-way leaves nothing behind.
    try {
      new Registry<Connector>("connector").registerExternal(namespace, ...ext.connectors)
      new Registry<B>("block").registerExternal(namespace, ...(ext.blocks as B[]))
      for (const [kind, registry, items] of [["connector", connectors, ext.connectors], ["block", blocks, ext.blocks]] as const)
        for (const item of items)
          for (const id of [item.manifest.id, ...(item.manifest.renamedFrom ?? [])])
            if ((registry as Registry<BlockDefinitionLike>).get(id)) throw new Error(`${kind} "${id}" is already registered`)
      connectors.registerExternal(namespace, ...ext.connectors)
      blocks.registerExternal(namespace, ...(ext.blocks as B[]))
    } catch (e) {
      return disabled((e as Error).message)
    }
    return { ...base, status: "active" }
  })
}

/** Why an id is not available, when it belongs to an extension that is switched off ("acme.jira" → "extension acme is disabled: …"). */
export function disabledExtensionNote(id: string, report: readonly ExtensionReport[]): string | undefined {
  const dot = id.indexOf(".")
  if (dot < 0) return undefined
  const ext = report.find((r) => r.namespace === id.slice(0, dot) && r.status === "disabled")
  return ext ? `extension "${ext.namespace}" is switched off: ${ext.reason}` : undefined
}
