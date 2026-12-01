import { z } from "zod"
import { blockShapes, type BlockManifest } from "./block"
import type { Shape } from "./transform"
import { connectorCapabilities, type Connector, type ConnectorManifest } from "./connector"
import { EntitySchema, type EntityKind } from "./entities"
import { allFields, type FieldMeta } from "./fields"
import { ViewSpecSchema } from "./view"
import { ScanResultSchema } from "./scan"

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
}

export interface Catalog {
  connectors: CatalogConnector[]
  blocks: CatalogBlock[]
  /** Fields per entity kind — what transforms and block props may reference. */
  fields: Record<EntityKind, FieldMeta[]>
  schemas: {
    viewSpec: unknown
    scanResult: unknown
    entity: unknown
  }
}

const toJsonSchema = (schema: z.ZodType) => z.toJSONSchema(schema, { io: "input", unrepresentable: "any" })

export function buildCatalog(
  connectors: Connector[],
  blocks: BlockManifest[],
  statusOf: (connectorId: string) => ConnectorStatus,
): Catalog {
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
    })),
    fields: allFields(),
    schemas: {
      viewSpec: toJsonSchema(ViewSpecSchema),
      scanResult: toJsonSchema(ScanResultSchema),
      entity: toJsonSchema(EntitySchema),
    },
  }
}
