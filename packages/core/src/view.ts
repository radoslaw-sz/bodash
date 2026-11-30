import { z } from "zod"
import { RepoScopeSchema } from "./repository"

/**
 * ViewSpec is the only format through which AI (or a human) configures the
 * Portal. A view is a grid of widgets; each widget = block + data source + props.
 *
 * Scope lives on data sources: each widget reads from one, several or all
 * repositories (`source.repos`), with the view's `scope.repos` as default —
 * so one view can mix repositories. Templates ship without scope.
 */

export const DataSourceSchema = z.object({
  connector: z.string().describe("Connector id, e.g. 'github'"),
  resource: z.string().describe("Resource id exposed by the connector, e.g. 'commits'"),
  params: z
    .record(z.string(), z.string())
    .optional()
    .describe("Resource params. Leave out repo / project — they come from the scope (repos). Filters like branch, state, environment go here."),
  repos: RepoScopeSchema.optional().describe(
    "Repositories this source reads from: '*' (all scanned repositories using the connector) or a list of repository ids from list_repositories. Omit to use the view's scope.repos. Several repositories → data is merged.",
  ),
})

export const WidgetSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  block: z.string().describe("Block id from the catalog, e.g. 'commit-list'"),
  source: DataSourceSchema.optional(),
  props: z.record(z.string(), z.unknown()).optional(),
  requires: z
    .array(z.string())
    .optional()
    .describe("Extra capabilities the widget needs beyond reading its source (e.g. 'pipeline-run:write'). The widget is hidden while no connected integration provides them."),
  layout: z
    .object({ w: z.number().int().min(1).max(12).default(6) })
    .optional()
    .describe("Width in a 12-column grid"),
})

export const CardSizeSchema = z.object({
  w: z.number().int().min(1).max(12).describe("Width in the dashboard's 12-column grid"),
  h: z.number().int().min(1).max(12).describe("Height in dashboard rows (~80px each)"),
})

export const ViewCardSchema = z
  .object({
    widgets: z
      .array(WidgetSchema)
      .min(1)
      .describe("1–3 compact widgets summarising the view: stat-cards, lists/tables with a small limit (≤5). Same rules as view widgets; layout.w is relative to the card."),
    size: CardSizeSchema.optional().describe("Initial card size on the dashboard; default 4×4"),
  })
  .describe("Short version of the view, shown as a card on the main dashboard. The full view stays at /views/<id>.")

export const ViewScopeSchema = z.object({
  repos: RepoScopeSchema.optional().describe("Default repositories for widgets that do not set source.repos; omitted = '*'"),
})

export const ViewSpecSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/, "kebab-case id")
    .describe("URL-safe id"),
  title: z.string().min(1),
  description: z.string().optional(),
  scope: ViewScopeSchema.optional().describe("Defaults for the widgets' data sources"),
  templateId: z.string().optional().describe("Template this view was created from (set by the Portal)"),
  widgets: z.array(WidgetSchema),
  card: ViewCardSchema.optional(),
  createdBy: z.enum(["seed", "template", "ai", "user"]).default("ai"),
  updatedAt: z.string().optional(),
})

export type DataSource = z.infer<typeof DataSourceSchema>
export type Widget = z.infer<typeof WidgetSchema>
export type ViewCard = z.infer<typeof ViewCardSchema>
export type CardSize = z.infer<typeof CardSizeSchema>
export type ViewScope = z.infer<typeof ViewScopeSchema>
export type ViewSpec = z.infer<typeof ViewSpecSchema>
export type ViewSpecInput = z.input<typeof ViewSpecSchema>

/** Connector ids a view needs, in first-use order — derived from its widgets' data sources. */
export function requiredConnectors(view: Pick<ViewSpecInput, "widgets">): string[] {
  return [...new Set(view.widgets.flatMap((w) => (w.source ? [w.source.connector] : [])))]
}

export const DEFAULT_CARD_SIZE: CardSize = { w: 4, h: 4 }

/**
 * The card (short version) of a view. Without an explicit `card`: the view's
 * stat-cards, otherwise its first widget. Widget ids get a `card:` prefix so
 * they never clash with the full view's widgets.
 */
export function cardOf(view: Pick<ViewSpec, "widgets" | "card">): { widgets: Widget[]; size: CardSize } {
  const stats = view.widgets.filter((w) => w.block === "stat-card")
  const widgets = view.card?.widgets ?? (stats.length ? stats : view.widgets.slice(0, 1))
  return {
    widgets: widgets.map((w) => ({ ...w, id: `card:${w.id}` })),
    size: view.card?.size ?? DEFAULT_CARD_SIZE,
  }
}
