import type { BlockDefinitionLike } from "./extensions-types"
import type { Connector } from "./connector"
import { Registry } from "./registry"
import { checkEntityDeclaration, isBuiltinKind } from "./fields"
import { builtWithFits, sdkSatisfies } from "./sdk-version"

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
  /**
   * `build`: built into this image from a checkout (BODASH_EXTENSIONS_DIR). `runtime`: a bundle a
   * BoDash project built (`bodash deploy`), loaded at start-up from BODASH_EXTENSIONS_PATH. Default `build`.
   */
  source?: "build" | "runtime"
  /** A runtime bundle carries its own copy of the SDK: the version it was built with (`bodash.ext.json` `builtWith`). */
  builtWith?: string
  /** A short hash of the runtime bundle, so a deploy can tell which one runs. */
  hash?: string
  /** The bundle could not be read or loaded: the extension is switched off with this reason. */
  error?: string
}

export interface ExtensionReport {
  namespace: string
  status: "active" | "disabled"
  source: "build" | "runtime"
  sdk: string
  builtWith?: string
  hash?: string
  /** Why it is disabled. */
  reason?: string
  connectors: string[]
  blocks: string[]
}

export interface RegisterExtensionsOptions {
  /**
   * A last check once names and collisions passed, before anything is registered (the Portal checks
   * a runtime extension's view templates against the catalog). A string switches the extension off.
   */
  check?: (ext: LoadedExtension) => string | undefined
}

export function registerExtensions<B extends BlockDefinitionLike>(
  connectors: Registry<Connector>,
  blocks: Registry<B>,
  extensions: readonly LoadedExtension[],
  sdkVersion: string,
  options: RegisterExtensionsOptions = {},
): ExtensionReport[] {
  return extensions.map((ext) => {
    const { namespace, sdk } = ext.manifest
    const source = ext.source ?? "build"
    const base = {
      namespace,
      source,
      sdk,
      ...(ext.builtWith !== undefined && { builtWith: ext.builtWith }),
      ...(ext.hash !== undefined && { hash: ext.hash }),
      connectors: ext.connectors.map((c) => c.manifest.id),
      blocks: ext.blocks.map((b) => b.manifest.id),
    }
    const disabled = (reason: string): ExtensionReport => ({ ...base, status: "disabled", reason })
    if (ext.error) return disabled(ext.error)
    try {
      if (!sdkSatisfies(sdk, sdkVersion)) return disabled(`written for SDK ${sdk}, this BoDash provides ${sdkVersion}`)
    } catch (e) {
      return disabled(`invalid "sdk" range in bodash.ext.json: ${(e as Error).message}`)
    }
    if (source === "runtime") {
      // The bundle has its own copy of the SDK: what it was built with must exist in this BoDash.
      if (!ext.builtWith) return disabled(`the bundle does not say which SDK built it ("builtWith" in bodash.ext.json): rebuild it with \`bodash deploy\``)
      const fits = builtWithFits(ext.builtWith, sdkVersion)
      if (fits !== true) return disabled(fits)
      // Catalog blocks are server components inside the Portal's build: a bundle cannot add them.
      if (ext.blocks.length) return disabled(`catalog blocks need a build (${base.blocks.join(", ")}): use sandbox blocks in a BoDash project, or a bodash checkout for catalog blocks`)
      // A manifest is data: the Portal reads it with its own zod (the bundle carries another copy), so no schemas or functions in it.
      for (const c of ext.connectors) if (!isPlainData(c.manifest)) return disabled(`connector "${c.manifest.id}": its manifest must be plain data (no functions, classes or schemas)`)
    }
    // Check everything (names against the namespace, collisions with what is registered) before registering anything, so a failure half-way leaves nothing behind.
    try {
      new Registry<Connector>("connector").registerExternal(namespace, ...ext.connectors)
      new Registry<B>("block").registerExternal(namespace, ...(ext.blocks as B[]))
      for (const [kind, registry, items] of [["connector", connectors, ext.connectors], ["block", blocks, ext.blocks]] as const)
        for (const item of items)
          for (const id of [item.manifest.id, ...(item.manifest.renamedFrom ?? [])])
            if ((registry as Registry<BlockDefinitionLike>).get(id)) throw new Error(`${kind} "${id}" is already registered`)
      const kindErrors = checkConnectorEntities(ext.connectors, namespace, connectors.list())
      if (kindErrors.length) return disabled(kindErrors.join("; "))
      const reason = options.check?.(ext)
      if (reason) return disabled(reason)
      connectors.registerExternal(namespace, ...ext.connectors)
      blocks.registerExternal(namespace, ...(ext.blocks as B[]))
    } catch (e) {
      return disabled((e as Error).message)
    }
    return { ...base, status: "active" }
  })
}

/**
 * The entity kinds connectors declare and use: each declaration valid
 * (`checkEntityDeclaration`) and named in `namespace`, declared once (here
 * and among `registered`), and every resource on a built-in kind or one
 * declared in the same namespace. Built-in connectors (`namespace`
 * undefined) declare none: built-in kinds live in `entities.ts`.
 */
export function checkConnectorEntities(
  connectors: readonly Pick<Connector, "manifest">[],
  namespace: string | undefined,
  registered: readonly Pick<Connector, "manifest">[] = [],
): string[] {
  const errors: string[] = []
  const taken = new Set(registered.flatMap((c) => (c.manifest.entities ?? []).map((d) => d.kind)))
  const declared = new Set<string>()
  for (const c of connectors) {
    const at = `connector "${c.manifest.id}"`
    for (const d of c.manifest.entities ?? []) {
      if (namespace === undefined) {
        errors.push(`${at}: built-in connectors declare no entity kinds — add "${d.kind}" to entities.ts`)
        continue
      }
      errors.push(...checkEntityDeclaration(d, namespace).map((e) => `${at}: ${e}`))
      if (declared.has(d.kind) || taken.has(d.kind)) errors.push(`${at}: entity "${d.kind}" is already declared`)
      declared.add(d.kind)
    }
  }
  for (const c of connectors)
    for (const r of c.manifest.resources)
      if (!isBuiltinKind(r.entity) && !declared.has(r.entity))
        errors.push(`connector "${c.manifest.id}" resource "${r.id}": unknown entity kind "${r.entity}" — use a built-in one or declare it in \`entities\``)
  return errors
}

/** Survives a JSON round trip unchanged: plain objects, arrays, strings, finite numbers, booleans, null. */
export function isPlainData(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true
  if (typeof value === "number") return Number.isFinite(value)
  if (Array.isArray(value)) return value.every(isPlainData)
  if (typeof value !== "object") return false
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return false
  return Object.values(value).every((v) => v === undefined || isPlainData(v))
}

/** Why an id is not available, when it belongs to an extension that is switched off ("acme.jira" → "extension acme is disabled: …"). */
export function disabledExtensionNote(id: string, report: readonly ExtensionReport[]): string | undefined {
  const dot = id.indexOf(".")
  if (dot < 0) return undefined
  const ext = report.find((r) => r.namespace === id.slice(0, dot) && r.status === "disabled")
  return ext ? `extension "${ext.namespace}" is switched off: ${ext.reason}` : undefined
}
