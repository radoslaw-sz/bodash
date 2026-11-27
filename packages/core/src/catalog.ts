import { z } from "zod"
import type { BlockManifest } from "./block"
import type { Connector, ConnectorManifest } from "./connector"
import { EntitySchema } from "./entities"
import { ViewSpecSchema } from "./view"
import { ScanResultSchema } from "./scan"

/**
 * Catalog = everything an AI agent needs to know to configure the Portal:
 * available connectors (+ their resources and status), blocks (+ JSON schema
 * of their props) and the JSON schemas of ViewSpec / ScanResult.
 */

export type ConnectorStatus = "connected" | "mock"

export interface CatalogConnector extends Omit<ConnectorManifest, "templates"> {
  status: ConnectorStatus
  templates: string[]
}

export interface CatalogBlock {
  id: string
  title: string
  description: string
  accepts: BlockManifest["accepts"]
  defaultWidth?: number
  propsSchema: unknown
}

export interface Catalog {
  connectors: CatalogConnector[]
  blocks: CatalogBlock[]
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
    })),
    blocks: blocks.map((b) => ({
      id: b.id,
      title: b.title,
      description: b.description,
      accepts: b.accepts,
      defaultWidth: b.defaultWidth,
      propsSchema: toJsonSchema(b.props),
    })),
    schemas: {
      viewSpec: toJsonSchema(ViewSpecSchema),
      scanResult: toJsonSchema(ScanResultSchema),
      entity: toJsonSchema(EntitySchema),
    },
  }
}
