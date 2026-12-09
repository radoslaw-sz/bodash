import { blockFieldRefs, blockShapes, type BlockManifest } from "./block"
import { connectorCapabilities, type Connector, type ConnectorResource, type NativeDimension } from "./connector"
import { entityKinds, type EntityKindInfo } from "./fields"
import { MAIN_INPUT, SANDBOX_BLOCK } from "./sandbox-limits"
import { widgetSources } from "./sandbox"
import { SHARED_DIMENSIONS } from "./scope"
import { outputFields, shapeOf, validateSource } from "./transform"
import { migrateViewInput, ViewSpecSchema, type BlockMigrations, type Widget } from "./view"

/**
 * Whether a widget fits the catalog — pure, on the registries passed in, so
 * the Portal (on save and on open) and tests (every connector's templates)
 * run the same checks.
 */

/** The connectors and catalog blocks a widget is checked against. */
export interface WidgetCatalog {
  connector(id: string): Pick<Connector, "manifest"> | undefined
  block(id: string): { manifest: BlockManifest } | undefined
  /** Entity kinds, built-in and declared by connectors; default: the built-in ones. */
  entity?(kind: string): EntityKindInfo | undefined
  /** Appended to "unknown connector / block" errors, e.g. ` (extension "acme" is switched off: …)`. */
  note?(id: string): string
}

const builtinKinds = entityKinds()

/** The entity kind a resource maps to, or why it is unknown. */
function kindOf(catalog: Pick<WidgetCatalog, "entity" | "note">, r: ConnectorResource): EntityKindInfo | string {
  const kind = catalog.entity ? catalog.entity(r.entity) : builtinKinds.get(r.entity)
  return kind ?? `resource "${r.id}" maps to unknown entity kind "${r.entity}"${catalog.note?.(r.entity) ?? ""}`
}

/**
 * A widget's data sources against the inputs its block declares (sandbox
 * blocks, and catalog blocks with `inputs`): every input has a source and no
 * source is undeclared; each source's connector, resource, range and
 * transform are valid; its shape is one the input takes; and the fields the
 * props point at (`refs`, per input) exist in its output.
 */
export function checkInputs(
  w: Widget,
  blockId: string,
  inputs: Record<string, { shapes: readonly string[] }>,
  refs: Map<string, string[]>,
  catalog: Pick<WidgetCatalog, "connector" | "entity" | "note">,
): string[] {
  const errors: string[] = []
  const sources = new Map(widgetSources(w))
  for (const name of Object.keys(inputs))
    if (!sources.has(name)) errors.push(name === "main" ? `input "main" needs the widget's source` : `input "${name}" needs sources.${name}`)
  for (const name of sources.keys())
    if (!inputs[name]) errors.push(`${name === "main" ? "source" : `sources.${name}`}: block "${blockId}" has no input "${name}" (inputs: ${Object.keys(inputs).join(", ") || "none"})`)

  for (const [name, source] of sources) {
    const input = inputs[name]
    if (!input) continue
    const at = name === "main" ? "source" : `sources.${name}`
    const c = catalog.connector(source.connector)
    const r = c?.manifest.resources.find((r) => r.id === source.resource)
    if (!c) {
      errors.push(`${at}: unknown connector "${source.connector}"`)
      continue
    }
    if (!r) {
      errors.push(`${at}: connector "${c.manifest.id}" has no resource "${source.resource}"`)
      continue
    }
    const kind = kindOf(catalog, r)
    if (typeof kind === "string") {
      errors.push(`${at}: ${kind}`)
      continue
    }
    const sourceErrors = validateSource(kind, source)
    errors.push(...sourceErrors.map((e) => `${at}.${e}`))
    const shape = shapeOf(source.transform)
    if (!input.shapes.includes(shape)) errors.push(`${at}: input "${name}" of "${blockId}" takes ${input.shapes.join(" / ")} data, the transform produces ${shape}`)
    else if (!sourceErrors.length) {
      const fields = outputFields(kind, source.transform).map((f) => f.name)
      for (const ref of new Set(refs.get(name) ?? []))
        if (!fields.includes(ref)) errors.push(`props refer to field "${ref}" of input "${name}", which the data does not have (fields: ${fields.join(", ")})`)
    }
  }
  return errors
}

/**
 * Whether one widget of a catalog block fits the catalog: its block and props,
 * its source's connector and resource, range and transform (fields exist,
 * types fit), the block's shapes and the fields its props point at. Sandbox
 * widgets are checked against their pinned version by the Portal instead.
 */
export function checkCatalogWidget(w: Widget, catalog: WidgetCatalog): string[] {
  const note = (id: string) => catalog.note?.(id) ?? ""
  const errors: string[] = []
  const block = catalog.block(w.block)
  const props = block?.manifest.props.safeParse(w.props ?? {})
  if (!block) errors.push(`unknown block "${w.block}"${note(w.block)}`)
  else if (!props!.success) errors.push(`invalid props — ${props!.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`)
  // Blocks with named inputs: every input from its own source (main = `source`), as sandbox blocks.
  if (block?.manifest.inputs) {
    const refs = props?.success && block.manifest.fieldRefs ? blockFieldRefs(block.manifest.fieldRefs(props.data)) : new Map<string, string[]>()
    return [...errors, ...checkInputs(w, block.manifest.id, block.manifest.inputs, refs, catalog)]
  }
  if (w.sources && Object.keys(w.sources).length) return [...errors, `sources: block "${w.block}" reads only \`source\` (only blocks that declare inputs take more)`]
  if (!w.source) return errors
  const c = catalog.connector(w.source.connector)
  const r = c?.manifest.resources.find((r) => r.id === w.source!.resource)
  if (!c) return [...errors, `unknown connector "${w.source.connector}"${note(w.source.connector)}`]
  if (!r) return [...errors, `connector "${c.manifest.id}" has no resource "${w.source.resource}"`]
  const kind = kindOf(catalog, r)
  if (typeof kind === "string") return [...errors, `source: ${kind}`]
  const sourceErrors = validateSource(kind, w.source)
  errors.push(...sourceErrors.map((e) => `source.${e}`))
  if (!block) return errors
  const shape = shapeOf(w.source.transform)
  if (!blockShapes(block.manifest).includes(shape))
    errors.push(`block "${w.block}" renders ${blockShapes(block.manifest).join(" / ")} data, but the source's transform produces ${shape}`)
  else if (shape !== "series" && block.manifest.accepts !== "any" && !block.manifest.accepts.includes(r.entity))
    errors.push(`block "${w.block}" does not accept "${r.entity}"`)
  else if (block.manifest.fieldRefs && props?.success && !sourceErrors.length) {
    const fields = outputFields(kind, w.source.transform).map((f) => f.name)
    for (const ref of blockFieldRefs(block.manifest.fieldRefs(props.data)).get(MAIN_INPUT) ?? [])
      if (!fields.includes(ref)) errors.push(`props refer to field "${ref}", which the data does not have (fields: ${fields.join(", ")})`)
  }
  return errors
}

/**
 * A connector's view template against the catalog: the ViewSpec schema,
 * every widget of the view and its cards (catalog blocks only — a template
 * cannot rely on a user's sandbox blocks), unique card and widget ids,
 * `requires` among the capabilities connectors provide, native dimensions in
 * source scopes, and no view scope (the user picks repositories when adding).
 */
export function checkTemplate(template: unknown, catalog: WidgetCatalog & { connectors: Pick<Connector, "manifest">[] }, migrations?: BlockMigrations): string[] {
  const parsed = ViewSpecSchema.safeParse(migrateViewInput(template, migrations))
  if (!parsed.success) return parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`)
  const view = parsed.data
  const errors: string[] = []
  if (view.createdBy !== "template") errors.push(`createdBy: "${view.createdBy}" — templates say "template"`)
  if (view.scope && Object.keys(view.scope).length) errors.push(`scope: templates have none — the user picks repositories when adding the view`)
  if (!view.cards?.length) errors.push(`cards: none — add at least a main "summary" card for the dashboard`)

  const capabilities = new Set(catalog.connectors.flatMap((c) => connectorCapabilities(c.manifest)))
  const dimensions = new Map<string, NativeDimension>(catalog.connectors.flatMap((c) => (c.manifest.dimensions ?? []).map((d) => [`${c.manifest.id}:${d.name}`, d] as const)))
  const unique = (where: string, ids: string[]) => {
    const seen = new Set<string>()
    for (const id of ids) {
      if (seen.has(id)) errors.push(`${where}: duplicate id "${id}"`)
      seen.add(id)
    }
  }
  unique("cards", (view.cards ?? []).map((c) => c.id))
  unique("widgets", view.widgets.map((w) => w.id))
  for (const c of view.cards ?? []) unique(`card ${c.id} widgets`, c.widgets.map((w) => w.id))

  const all = [...view.widgets.map((w) => ({ w, at: `widget ${w.id}` })), ...(view.cards ?? []).flatMap((c) => c.widgets.map((w) => ({ w, at: `card ${c.id} widget ${w.id}` })))]
  for (const { w, at } of all) {
    if (w.block === SANDBOX_BLOCK) {
      errors.push(`${at}: sandbox blocks belong to one BoDash instance — templates use catalog blocks`)
      continue
    }
    errors.push(...checkCatalogWidget(w, catalog).map((e) => `${at}: ${e}`))
    for (const [name, source] of widgetSources(w)) {
      const where = `${at}: ${name === "main" ? "source" : `sources.${name}`}`
      for (const [dim, value] of Object.entries(source.scope ?? {})) {
        if ((SHARED_DIMENSIONS as readonly string[]).includes(dim)) continue
        const def = dimensions.get(dim)
        if (!def) errors.push(`${where}.scope.${dim}: unknown dimension`)
        else if (def.values && value && value !== "*")
          for (const id of value) if (!def.values.some((v) => v.id === id)) errors.push(`${where}.scope.${dim}: unknown value "${id}"`)
      }
      if (source.scope?.repo && source.scope.repo !== "*") errors.push(`${where}.scope.repo: templates do not name repositories`)
    }
    for (const cap of w.requires ?? []) if (!capabilities.has(cap)) errors.push(`${at}: no connector provides capability "${cap}"`)
  }
  return errors
}
