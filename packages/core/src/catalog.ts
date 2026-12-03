import { z } from "zod"
import { blockShapes, type BlockManifest } from "./block"
import type { Shape } from "./transform"
import { connectorCapabilities, type Connector, type ConnectorManifest } from "./connector"
import { EntitySchema, type EntityKind } from "./entities"
import { allFields, type FieldMeta } from "./fields"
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

export interface CatalogConnector extends Omit<ConnectorManifest, "templates"> {
  status: ConnectorStatus
  templates: string[]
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

export interface Catalog {
  connectors: CatalogConnector[]
  blocks: CatalogBlock[]
  /** AI-written blocks rendered in a sandbox (newest version of each). */
  sandboxBlocks: CatalogSandboxBlock[]
  /** Fields per entity kind — what transforms and block props may reference. */
  fields: Record<EntityKind, FieldMeta[]>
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
  return {
    ...rest,
    blocks: blocks.map(({ propsSchema: _props, ...b }) => b),
    sandboxBlocks: sandboxBlocks.map(({ propsSchema: _props, ...b }) => b),
    details:
      "Props of a catalog block: get_prompt('create-view', { blocks: 'table,chart' }). Props of a saved sandbox block: get_sandbox_block. " +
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
  return {
    connectors: connectors.map(({ manifest: { templates, ...m } }) => ({
      ...m,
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
    fields: allFields(),
    schemas: {
      viewSpec: contract.viewSpec,
      scanResult: toJsonSchema(ScanResultSchema),
      entity: toJsonSchema(EntitySchema),
      range: contract.range,
      transform: contract.transform,
      sandboxBlock: contract.sandboxBlock,
    },
    schemaHash: contract.schemaHash,
  }
}
