import { z } from "zod"

/**
 * ViewSpec is the only format through which AI (or a human) configures the
 * Portal. A view is a grid of widgets; each widget = block + data source + props.
 */

export const DataSourceSchema = z.object({
  connector: z.string().describe("Connector id, e.g. 'github'"),
  resource: z.string().describe("Resource id exposed by the connector, e.g. 'commits'"),
  params: z.record(z.string(), z.string()).optional(),
})

export const WidgetSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  block: z.string().describe("Block id from the catalog, e.g. 'commit-list'"),
  source: DataSourceSchema.optional(),
  props: z.record(z.string(), z.unknown()).optional(),
  layout: z
    .object({ w: z.number().int().min(1).max(12).default(6) })
    .optional()
    .describe("Width in a 12-column grid"),
})

export const ViewSpecSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/, "kebab-case id")
    .describe("URL-safe id"),
  title: z.string().min(1),
  description: z.string().optional(),
  widgets: z.array(WidgetSchema),
  createdBy: z.enum(["seed", "template", "ai", "user"]).default("ai"),
  updatedAt: z.string().optional(),
})

export type DataSource = z.infer<typeof DataSourceSchema>
export type Widget = z.infer<typeof WidgetSchema>
export type ViewSpec = z.infer<typeof ViewSpecSchema>
export type ViewSpecInput = z.input<typeof ViewSpecSchema>
