import { z } from "zod"
import { migrateScope, ScopeSchema } from "./scope"
import { RangeSchema, TransformSchema } from "./transform"
import { RefreshSchema } from "./cache-policy"

/**
 * ViewSpec is the only format through which AI (or a human) configures the
 * Portal. A view is a grid of widgets; each widget = block + data source + props.
 *
 * Scope lives on data sources: each widget reads from what its `source.scope`
 * picks per dimension (repositories, connections…), falling back to the view's
 * `scope` per dimension — so one view can mix repositories. Templates ship
 * without scope. Design: docs/SCOPE.md.
 */

export const DataSourceSchema = z.object({
  connector: z.string().describe("Connector id, e.g. 'github'"),
  resource: z.string().describe("Resource id exposed by the connector, e.g. 'commits'"),
  params: z
    .record(z.string(), z.string())
    .optional()
    .describe("Resource params. Leave out repo / project — they come from the scope (repos). Filters like branch, state, environment go here."),
  scope: ScopeSchema.optional().describe(
    "What this source reads from, per dimension — e.g. { repo: ['github.com/acme/api'] }. Each dimension set here replaces the view's scope for that dimension; omit to use the view's. Several repositories → data is merged.",
  ),
  range: RangeSchema.optional(),
  transform: TransformSchema.optional(),
  refresh: RefreshSchema.optional(),
})

export const WidgetSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  block: z.string().describe("Block id from the catalog, e.g. 'commit-list'"),
  source: DataSourceSchema.optional(),
  sources: z
    .record(z.string().regex(/^[a-z][a-zA-Z0-9]*$/, "input name: camelCase identifier"), DataSourceSchema)
    .optional()
    .describe("Extra named data sources, only for blocks that declare more inputs (sandbox blocks): sources[name] feeds the block's input `name`; `source` feeds `main`."),
  props: z.record(z.string(), z.unknown()).optional(),
  requires: z
    .array(z.string())
    .optional()
    .describe("Extra capabilities the widget needs beyond reading its source (e.g. 'pipeline-run:write'). The widget is hidden while no connected integration provides them."),
  layout: z
    .object({ w: z.number().int().min(1).max(12).default(6) })
    .optional()
    .describe("Width in a 12-column grid"),
  origin: z
    .object({ blockId: z.string(), version: z.number().int().min(1) })
    .optional()
    .describe("Set by the Portal: the sandbox block version this widget was promoted from. Keep it as is."),
})

export const CardSizeSchema = z.object({
  w: z.number().int().min(1).max(12).describe("Width in the dashboard's 12-column grid"),
  h: z.number().int().min(1).max(12).describe("Height in dashboard rows (~80px each)"),
})

export const ViewCardSchema = z
  .object({
    id: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]*$/, "kebab-case id")
      .describe("Card id, unique within the view, e.g. 'summary', 'failures'. Dashboard items point at it (cardId)."),
    title: z.string().optional().describe("Short label shown after the view title on the dashboard, e.g. 'Failures'. Usually omitted on the first card."),
    widgets: z
      .array(WidgetSchema)
      .min(1)
      .describe("1–3 compact widgets: stat / stat-row, lists / tables with a small limit (≤5). Same rules as view widgets; layout.w is relative to the card."),
    size: CardSizeSchema.optional().describe("Initial card size on the dashboard; default 4×4"),
  })
  .describe("A short version of the view, shown as a card on the main dashboard. The full view stays at /views/<id>.")

/** @deprecated the view's scope is a `Scope` (dimension map). */
export const ViewScopeSchema = ScopeSchema

export const ViewSpecSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/, "kebab-case id")
    .describe("URL-safe id"),
  title: z.string().min(1),
  description: z.string().optional(),
  scope: ScopeSchema.optional().describe("Default scope for the widgets' data sources, per dimension (e.g. { repo: [...] }); omitted = everything"),
  templateId: z.string().optional().describe("Template this view was created from (set by the Portal)"),
  widgets: z.array(WidgetSchema),
  cards: z
    .array(ViewCardSchema)
    .optional()
    .describe("Short versions of the view for the main dashboard; each one can be pinned on its own. The first card is the main one (pinned when the view is added)."),
  createdBy: z.enum(["seed", "template", "ai", "user"]).default("ai"),
  updatedAt: z.string().optional(),
})

export type DataSource = z.infer<typeof DataSourceSchema>
export type Widget = z.infer<typeof WidgetSchema>
export type ViewCard = z.infer<typeof ViewCardSchema>
export type CardSize = z.infer<typeof CardSizeSchema>
export type ViewScope = z.infer<typeof ScopeSchema>
export type ViewSpec = z.infer<typeof ViewSpecSchema>
export type ViewSpecInput = z.input<typeof ViewSpecSchema>

/** Connector ids a view needs, in first-use order — derived from its widgets' data sources. */
export function requiredConnectors(view: Pick<ViewSpecInput, "widgets">): string[] {
  return [...new Set(view.widgets.flatMap((w) => [...(w.source ? [w.source.connector] : []), ...Object.values(w.sources ?? {}).map((s) => s.connector)]))]
}

/** Id of the card derived from a view without `cards` (and of migrated single `card`s). */
export const DEFAULT_CARD_ID = "summary"

/**
 * Older view shapes → current, idempotent. Used by the store (on read) and by
 * validation (agents with an older prompt may still send them):
 * - `binding: { repo, env }` → `scope: { repo: [repo] }` (env dropped);
 * - `scope.repos` / `source.repos` → `scope.repo` / `source.scope.repo`;
 * - a single `card` → `cards: [{ id: "summary", ...card }]`.
 */
export function migrateViewInput(raw: unknown, blocks?: BlockMigrations): unknown {
  if (!raw || typeof raw !== "object") return raw
  let view = raw as Record<string, unknown> & { binding?: { repo?: string }; scope?: unknown; card?: object; cards?: unknown; widgets?: unknown }
  if ("binding" in view) {
    const { binding, ...rest } = view
    view = binding?.repo && !rest.scope ? { ...rest, scope: { repo: [binding.repo] } } : rest
  }
  if ("card" in view) {
    const { card, ...rest } = view
    view = card && !rest.cards ? { ...rest, cards: [{ id: DEFAULT_CARD_ID, ...card }] } : rest
  }
  if (view.scope) view = { ...view, scope: migrateScope(view.scope) }
  if (view.scope && blocks?.connectorAliases) view = { ...view, scope: renameScope(view.scope, blocks.connectorAliases) }
  const widgets = (list: unknown) => (Array.isArray(list) ? list.map((w) => migrateWidget(w, blocks)) : list)
  if ("widgets" in view) view = { ...view, widgets: widgets(view.widgets) }
  if (Array.isArray(view.cards)) view = { ...view, cards: view.cards.map((c) => (c && typeof c === "object" ? { ...c, widgets: widgets((c as { widgets?: unknown }).widgets) } : c)) }
  return view
}

function migrateWidget(raw: unknown, blocks?: BlockMigrations): unknown {
  const w = migrateBlock(migrateWidgetSource(raw))
  const renamed = blocks?.connectorAliases ? renameConnectors(w, blocks.connectorAliases) : w
  return blocks ? migratePromoted(renamed, blocks) : renamed
}

/** `old.id:name` → `new.id:name` (connection ids and native dimension keys). */
const renameConnectorPrefix = (id: string, aliases: Readonly<Record<string, string>>) => {
  const at = id.indexOf(":")
  const head = at < 0 ? id : id.slice(0, at)
  return head in aliases ? aliases[head] + id.slice(head.length) : id
}

function renameScope(scope: unknown, aliases: Readonly<Record<string, string>>): unknown {
  if (!scope || typeof scope !== "object") return scope
  return Object.fromEntries(
    Object.entries(scope).map(([dim, values]) => [
      renameConnectorPrefix(dim, aliases),
      dim === "connection" && Array.isArray(values) ? values.map((v) => (typeof v === "string" ? renameConnectorPrefix(v, aliases) : v)) : values,
    ]),
  )
}

function renameSource(source: unknown, aliases: Readonly<Record<string, string>>): unknown {
  if (!source || typeof source !== "object") return source
  const s = source as { connector?: unknown; scope?: unknown }
  return {
    ...s,
    ...(typeof s.connector === "string" && s.connector in aliases ? { connector: aliases[s.connector] } : {}),
    ...(s.scope ? { scope: renameScope(s.scope, aliases) } : {}),
  }
}

/** A connector was renamed (`manifest.renamedFrom`): the widget's sources (and their scopes) follow. Idempotent. */
function renameConnectors(raw: unknown, aliases: Readonly<Record<string, string>>): unknown {
  if (!raw || typeof raw !== "object" || !Object.keys(aliases).length) return raw
  const w = raw as { source?: unknown; sources?: Record<string, unknown> }
  return {
    ...w,
    ...(w.source ? { source: renameSource(w.source, aliases) } : {}),
    ...(w.sources && typeof w.sources === "object" ? { sources: Object.fromEntries(Object.entries(w.sources).map(([k, v]) => [k, renameSource(v, aliases)])) } : {}),
  }
}

function migrateWidgetSource(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || !("source" in raw)) return raw
  const w = raw as { source?: Record<string, unknown> }
  if (!w.source || typeof w.source !== "object") return raw
  const { repos, ...source } = w.source
  const scope = source.scope ? migrateScope(source.scope) : undefined
  const next = repos !== undefined && !(scope as { repo?: unknown } | undefined)?.repo ? { ...(scope as object), repo: repos } : scope
  return { ...w, source: next ? { ...source, scope: next } : source }
}

type RawWidget = { block?: unknown; props?: Record<string, unknown>; source?: Record<string, unknown> & { transform?: Record<string, unknown> } }

const limitOf = (props: Record<string, unknown> | undefined, fallback: number) => (typeof props?.limit === "number" ? props.limit : fallback)

/**
 * The per-entity blocks that the generic ones replaced (views schema 3):
 * old block + props → new block + props (+ a `where` moved into the
 * source's transform). Pure data — applied on read and on save, so specs
 * from an older agent or plugin still land as the new blocks.
 */
const LEGACY_BLOCKS: Record<string, (w: RawWidget) => RawWidget> = {
  "stat-card": (w) => {
    const { label, tone, where } = (w.props ?? {}) as { label?: string; tone?: string; where?: { field?: string; in?: unknown[] } }
    const cond = where?.field && Array.isArray(where.in) ? [{ field: where.field, op: "in", value: where.in }] : []
    const transform = w.source?.transform ?? {}
    const source = cond.length && w.source ? { ...w.source, transform: { ...transform, where: [...((transform.where as unknown[]) ?? []), ...cond] } } : w.source
    return { ...w, block: "stat", props: { label: label ?? "", ...(tone ? { tone } : {}) }, ...(source ? { source } : {}) }
  },
  "commit-list": (w) => ({
    ...w,
    block: "list",
    props: {
      title: { field: "message" },
      subtitle: ["author", "branch"],
      aside: [{ field: "sha", format: "code" }, "timestamp"],
      refs: w.props?.showRefs !== false,
      limit: limitOf(w.props, 10),
    },
  }),
  "pipeline-runs": (w) => ({
    ...w,
    block: "list",
    props: {
      title: { field: "name" },
      status: "status",
      subtitle: ["branch", { field: "commitSha", format: "code" }, "event"],
      aside: ["startedAt", "durationSec"],
      limit: limitOf(w.props, 10),
    },
  }),
  "pull-request-table": (w) => ({
    ...w,
    block: "table",
    props: {
      columns: [
        { field: "number", label: "#", format: "text" },
        { field: "title", format: "link" },
        { field: "state" },
        { field: "checks" },
        { field: "author" },
        { field: "updatedAt", label: "Updated" },
      ],
      pageSize: limitOf(w.props, 20),
    },
  }),
  "deployment-list": (w) => ({
    ...w,
    block: "table",
    props: {
      columns: [
        { field: "status" },
        ...(w.props?.showProject === false ? [] : [{ field: "project", format: "link" }]),
        { field: "environment", format: "text" },
        { field: "commitMessage", label: "Commit" },
        { field: "creator", format: "text" },
        { field: "durationSec", label: "Build" },
        { field: "createdAt", label: "Created" },
      ],
      pageSize: limitOf(w.props, 20),
    },
  }),
  "project-grid": (w) => ({
    ...w,
    block: "table",
    props: {
      columns: [
        { field: "name", format: "link" },
        { field: "framework" },
        { field: "repo" },
        { field: "productionUrl", label: "Production", format: "link", href: "productionUrl" },
        { field: "updatedAt", label: "Updated" },
      ],
    },
  }),
}

/** Replaces a widget of a removed per-entity block with its generic equivalent; other widgets pass unchanged. */
export function migrateBlock(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw
  const w = raw as RawWidget
  const to = typeof w.block === "string" ? LEGACY_BLOCKS[w.block] : undefined
  return to ? to(w) : raw
}

// ── Promoted sandbox blocks ────────────────────────────────────────────────

/** A catalog block that replaces versions of a sandbox block (its manifest's `promotedFrom`). */
export interface BlockPromotion {
  /** Catalog block id. */
  to: string
  blockId: string
  versions: number[]
  /** Whether the catalog block takes these sandbox props as they are — see `strictAccepts`. */
  accepts(props: unknown): boolean
}

/**
 * What the Portal's block catalog says about promotions, consulted on every
 * read and save of a view (by every store and by `validateView`).
 */
export interface BlockMigrations {
  /** `{ oldConnectorId: currentId }` (`Registry.aliases()`): widgets and scopes that name an old connector follow it. */
  connectorAliases?: Readonly<Record<string, string>>
  promotions: readonly BlockPromotion[]
  /** Whether a block id exists in this build's catalog. */
  known(block: string): boolean
}

const SANDBOX = "sandbox"

/**
 * Sandbox widget ⇄ catalog widget, idempotent:
 * - forward: `{ block: "sandbox", props: { blockId, version, props } }` pinned
 *   to a promoted version, with props the catalog block accepts as they are →
 *   `{ block: <to>, props, origin: { blockId, version } }`;
 * - back: a widget whose block this build does not know but that carries
 *   `origin` (the promotion was reverted, or an older instance during a
 *   rolling deploy) → the sandbox widget it came from;
 * - anything else passes unchanged (other versions, props the catalog block
 *   would drop or refuse, unknown blocks without origin).
 * Data sources (`source`, `sources`) never change.
 */
export function migratePromoted(raw: unknown, blocks: BlockMigrations): unknown {
  if (!raw || typeof raw !== "object") return raw
  const w = raw as Record<string, unknown> & { block?: unknown; props?: unknown; origin?: unknown }
  if (w.block === SANDBOX) {
    const p = (w.props ?? {}) as { blockId?: unknown; version?: unknown; props?: unknown }
    const props = p.props ?? {}
    const to = blocks.promotions.find(
      (b) => b.blockId === p.blockId && typeof p.version === "number" && b.versions.includes(p.version) && blocks.known(b.to) && b.accepts(props),
    )
    if (!to) return raw
    return { ...w, block: to.to, props, origin: { blockId: p.blockId, version: p.version } }
  }
  const origin = w.origin as { blockId?: unknown; version?: unknown } | undefined
  if (typeof w.block === "string" && !blocks.known(w.block) && origin && typeof origin.blockId === "string" && typeof origin.version === "number") {
    const { origin: _origin, ...rest } = w
    return { ...rest, block: SANDBOX, props: { blockId: origin.blockId, version: origin.version, props: w.props ?? {} } }
  }
  return raw
}

/**
 * Paths of keys present in `input` but missing from `parsed` (deep: objects
 * and arrays by index) — what a schema would drop silently.
 */
export function droppedKeys(input: unknown, parsed: unknown, at = ""): string[] {
  if (Array.isArray(input)) return Array.isArray(parsed) ? input.flatMap((v, i) => droppedKeys(v, parsed[i], `${at}[${i}]`)) : []
  if (!input || typeof input !== "object" || !parsed || typeof parsed !== "object" || Array.isArray(parsed)) return []
  const out = parsed as Record<string, unknown>
  return Object.entries(input as Record<string, unknown>).flatMap(([k, v]) => {
    const path = at ? `${at}.${k}` : k
    if (v === undefined) return []
    return k in out ? droppedKeys(v, out[k], path) : [path]
  })
}

/**
 * Strict "takes these props as they are": the schema parses them and keeps
 * every key (defaults may be added) — so a promoted widget never loses a
 * prop silently, and a revert gets the same props back.
 */
export function strictAccepts(schema: { safeParse(v: unknown): { success: true; data: unknown } | { success: false } }) {
  return (props: unknown): boolean => {
    const r = schema.safeParse(props)
    return r.success && droppedKeys(props, r.data).length === 0
  }
}

export const DEFAULT_CARD_SIZE: CardSize = { w: 4, h: 4 }

/** A card ready to render: widget ids are prefixed so they never clash with the full view's widgets. */
export interface CardDef {
  id: string
  title?: string
  widgets: Widget[]
  size: CardSize
}

/**
 * The cards (short versions) of a view, first = main card. Without `cards`:
 * one card with the view's stats (stat / stat-row), otherwise its first widget.
 */
export function cardsOf(view: Pick<ViewSpec, "widgets" | "cards">): CardDef[] {
  const prefix = (card: string, widgets: Widget[]) => widgets.map((w) => ({ ...w, id: `card:${card}:${w.id}` }))
  if (view.cards?.length)
    return view.cards.map((c) => ({ id: c.id, title: c.title, widgets: prefix(c.id, c.widgets), size: c.size ?? DEFAULT_CARD_SIZE }))
  const stats = view.widgets.filter((w) => w.block === "stat" || w.block === "stat-row")
  return [{ id: DEFAULT_CARD_ID, widgets: prefix(DEFAULT_CARD_ID, stats.length ? stats : view.widgets.slice(0, 1)), size: DEFAULT_CARD_SIZE }]
}
