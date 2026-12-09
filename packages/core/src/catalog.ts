import { z } from "zod"
import { blockShapes, type BlockManifest } from "./block"
import type { Shape } from "./transform"
import { connectorCapabilities, type Connector, type ConnectorManifest } from "./connector"
import { EntitySchema } from "./entities"
import { entityKinds, kindJsonSchema, type FieldMeta } from "./fields"
import { ViewSpecSchema } from "./view"
import { ScanResultSchema } from "./scan"
import { RangeSchema, TransformSchema } from "./transform"
import { stableKey } from "./cache-policy"
import { SandboxBlockInputSchema, type SandboxBlockSummary } from "./sandbox"

/**
 * Catalog = everything an AI agent needs to know to configure the Portal:
 * available connectors (+ their resources and status), blocks (+ JSON schema
 * of their props) and the JSON schemas of ViewSpec / ScanResult.
 */

/** Connection status only — whether views show live or sample data is a view concern. */
export type ConnectorStatus = "connected" | "not-connected"

export interface CatalogConnector extends Omit<ConnectorManifest, "templates" | "entities"> {
  status: ConnectorStatus
  templates: string[]
  /** Entity kinds it declares (their fields: `fields` / `entityKinds`). */
  entities?: string[]
  /** Provider-neutral capabilities, e.g. 'pull-request:read'. Extras (write) are only usable while connected. */
  capabilities: string[]
}

export interface CatalogBlock {
  id: string
  title: string
  description: string
  accepts: BlockManifest["accepts"]
  shapes: Shape[]
  defaultWidth?: number
  propsSchema: unknown
  /** Props of the block's first example — how a widget typically configures it. */
  example?: Record<string, unknown>
}

/** A saved sandbox block (newest version), usable through block "sandbox" with props { blockId, version, props }. */
export interface CatalogSandboxBlock {
  id: string
  version: number
  title: string
  description: string
  inputs: SandboxBlockSummary["inputs"]
  propsSchema: unknown
  fieldRefs: SandboxBlockSummary["fieldRefs"]
  /** Props of its first example. */
  example?: Record<string, unknown>
  createdAt: string
  /** The catalog block this (newest) version was promoted to — use that block instead. */
  promotedTo?: string
}

export interface CatalogEntityKind {
  timeField: string
  title?: string
  description?: string
  declaredBy?: string
}

export interface Catalog {
  connectors: CatalogConnector[]
  blocks: CatalogBlock[]
  /** AI-written blocks rendered in a sandbox (newest version of each). */
  sandboxBlocks: CatalogSandboxBlock[]
  /** Fields per entity kind (built-in and declared) — what transforms and block props may reference. */
  fields: Record<string, FieldMeta[]>
  /** Per entity kind: the date field ranges default to; for declared kinds also what one record is and which connector declared it. */
  entityKinds: Record<string, CatalogEntityKind>
  schemas: {
    viewSpec: unknown
    scanResult: unknown
    entity: unknown
    range: unknown
    transform: unknown
    /** What save_sandbox_block accepts. */
    sandboxBlock: unknown
  }
  /** Fingerprint of the ViewSpec JSON schema — MCP servers built for another schema warn instead of silently differing. */
  schemaHash: string
}

/**
 * The catalog as an overview for an agent (`list_catalog`): what exists — connectors, blocks (id, shapes,
 * description, example), saved sandbox blocks, entity fields — without the JSON schemas that make it
 * ~90 KB: the view / range / transform schemas travel with the `create_view`, `update_view` and
 * `get_resource_data` tools, and a block's props come from `get_prompt('create-view', { blocks })`.
 * Takes the catalog as served by `/api/catalog` (extra keys such as `version` pass through).
 */
export function catalogSummary<T extends Catalog>(catalog: T) {
  const { schemas: _schemas, blocks, sandboxBlocks, ...rest } = catalog
  // Declared kinds: named and described in `entityKinds`; their fields come with get_prompt('create-view', { kinds }), so extensions do not grow the overview.
  const declared = new Set(Object.entries(catalog.entityKinds ?? {}).flatMap(([k, v]) => (v.declaredBy ? [k] : [])))
  return {
    ...rest,
    fields: Object.fromEntries(Object.entries(catalog.fields).filter(([k]) => !declared.has(k))),
    blocks: blocks.map(({ propsSchema: _props, ...b }) => b),
    sandboxBlocks: sandboxBlocks.map(({ propsSchema: _props, ...b }) => b),
    details:
      "Props of a catalog block: get_prompt('create-view', { blocks: 'table,chart' }). Props of a saved sandbox block: get_sandbox_block. " +
      "Fields of an entity kind a connector declares (entityKinds with declaredBy): get_prompt('create-view', { kinds: 'acme.email' }). " +
      "The view, range and transform JSON schemas are in the create_view, update_view and get_resource_data tool schemas.",
  }
}

/** FNV-1a (32-bit, hex) of a value's stable JSON — a fingerprint, not a security hash. */
export function schemaHash(jsonSchema: unknown): string {
  let h = 0x811c9dc5
  for (const ch of stableKey(jsonSchema)) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, "0")
}

/** JSON schemas of the view contract (what MCP tools accept), and their fingerprint. */
export function viewContract() {
  const viewSpec = toJsonSchema(ViewSpecSchema)
  const sandboxBlock = toJsonSchema(SandboxBlockInputSchema)
  return { viewSpec, range: toJsonSchema(RangeSchema), transform: toJsonSchema(TransformSchema), sandboxBlock, schemaHash: schemaHash({ viewSpec, sandboxBlock }) }
}

const toJsonSchema = (schema: z.ZodType) => z.toJSONSchema(schema, { io: "input", unrepresentable: "any" })

export function buildCatalog(
  connectors: Connector[],
  blocks: BlockManifest[],
  statusOf: (connectorId: string) => ConnectorStatus,
  sandboxBlocks: SandboxBlockSummary[] = [],
  promotedTo: (id: string, version: number) => string | undefined = () => undefined,
): Catalog {
  const contract = viewContract()
  const kinds = entityKinds(connectors).all()
  const declared = kinds.filter((k) => k.declaredBy)
  return {
    connectors: connectors.map(({ manifest: { templates, entities, ...m } }) => ({
      ...m,
      ...(entities?.length && { entities: entities.map((e) => e.kind) }),
      status: statusOf(m.id),
      templates: (templates ?? []).map((t) => t.id),
      capabilities: connectorCapabilities(m),
    })),
    blocks: blocks.map((b) => ({
      id: b.id,
      title: b.title,
      description: b.description,
      accepts: b.accepts,
      shapes: blockShapes(b),
      defaultWidth: b.defaultWidth,
      propsSchema: toJsonSchema(b.props),
      example: b.examples[0]?.props,
    })),
    sandboxBlocks: sandboxBlocks.map((b) => ({
      id: b.id,
      version: b.version,
      title: b.title,
      description: b.description,
      inputs: b.inputs,
      propsSchema: b.props,
      fieldRefs: b.fieldRefs,
      example: b.examples[0]?.props,
      createdAt: b.createdAt,
      ...(promotedTo(b.id, b.version) && { promotedTo: promotedTo(b.id, b.version) }),
    })),
    fields: Object.fromEntries(kinds.map((k) => [k.kind, k.fields])),
    entityKinds: Object.fromEntries(
      kinds.map((k) => [k.kind, { timeField: k.timeField, ...(k.declaredBy && { title: k.title, description: k.description, declaredBy: k.declaredBy }) }]),
    ),
    schemas: {
      viewSpec: contract.viewSpec,
      scanResult: toJsonSchema(ScanResultSchema),
      entity: declared.length ? { anyOf: [toJsonSchema(EntitySchema), ...declared.map(kindJsonSchema)] } : toJsonSchema(EntitySchema),
      range: contract.range,
      transform: contract.transform,
      sandboxBlock: contract.sandboxBlock,
    },
    schemaHash: contract.schemaHash,
  }
}
