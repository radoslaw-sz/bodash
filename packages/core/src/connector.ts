import type { Entity } from "./entities"
import type { EntityKindDeclaration } from "./fields"
import type { ViewSpecInput } from "./view"

/**
 * Connector = plugin that brings data from an external system (GitHub,
 * Vercel, JIRA, AWS…) into the Portal as normalized entities.
 */

export interface CredentialField {
  key: string
  label: string
  secret?: boolean
  required?: boolean
  help?: string
  placeholder?: string
  /** `url`: where the credentials are sent (host, base URL). Changing it on a saved connection requires re-entering every secret field, so a stored token cannot be redirected to another server. */
  kind?: "url"
}

export interface ResourceParam {
  key: string
  label: string
  required?: boolean
  example?: string
}

export interface ConnectorResource {
  id: string
  title: string
  description: string
  /** A built-in entity kind (`deployment`, …) or one a connector of the same extension declares in `entities` (`acme.email`). */
  entity: string
  params?: ResourceParam[]
  /** Fields only `Connector.enrich` fills (one request per item, e.g. CI checks) — the Portal asks for them for the rows a widget shows. */
  enriched?: string[]
}

export interface ConnectorManifest {
  /** Built-in: no dot (`github`). A customer's own: `<namespace>.<name>` (`acme.jira`) — see `Registry`. */
  id: string
  /**
   * Ids this connector used to have. Widgets, connections and repository picks
   * stored under an old id follow it: views are rewritten on read and save
   * (`migrateViewInput`), connections are moved once at start-up
   * (`applyConnectorAliases`).
   */
  renamedFrom?: string[]
  name: string
  description: string
  /** Lucide icon name; UI decides how to render it. */
  icon?: string
  /** Docs URL where the user can create a token. */
  credentialsUrl?: string
  credentials: CredentialField[]
  /**
   * Hints for the `scan-repo` prompt: what in a repository suggests this
   * integration is in use. Claude Code reads these; the Portal does not scan.
   */
  detect: {
    files?: string[]
    dependencies?: string[]
    patterns?: string[]
  }
  resources: ConnectorResource[]
  /**
   * Entity kinds this connector declares, for data no built-in kind describes
   * truthfully — only in a customer's extension, named `<namespace>.<name>`.
   * Plain data: fields as `FieldMeta`, a date `timeField`. Any resource of the
   * same extension may use them.
   */
  entities?: EntityKindDeclaration[]
  /**
   * Capabilities beyond reading resources (every resource already provides
   * `<entity>:read`), e.g. `pipeline-run:write` once the connector has actions.
   * Only granted while the connector is connected.
   */
  capabilities?: string[]
  /**
   * Native scope dimensions (docs/SCOPE.md): things only this provider has,
   * e.g. Vercel targets or GitHub workflows. The scope key is
   * `<connector id>:<name>`; `bind[name]` turns picked values into params.
   */
  dimensions?: NativeDimension[]
  /** How long fetched data stays fresh (stale-while-revalidate after that), e.g. '5m'. Widgets may override with source.refresh.ttl. */
  cache?: { ttl?: string }
  /** Views the Portal can propose right after the connector is set up. Without scope: the user picks repositories when adding. */
  templates?: ViewSpecInput[]
}

/**
 * One value of a scope dimension, as one connector sees it: its id and name,
 * the connection that reads it and the connector's public identifiers for it
 * (for `repo`: the scan's identifiers, e.g. { owner, repo }).
 */
export interface BindValue {
  dimension: string
  id: string
  name: string
  connection: string
  ids: Record<string, string>
}

/**
 * One request a data source fans out to: which connection runs it, the params
 * it adds, and the dimension values it covers (several when the API batches,
 * e.g. JQL `project in (…)`).
 */
export interface Query {
  connection: string
  params: Record<string, string>
  tags: Record<string, string[]>
}

/** Turns a set of values of one dimension into queries — the connector decides whether to batch. */
export type BindFn = (values: BindValue[], ctx: { resource: string }) => Query[]

/**
 * How scope values turn into requests for this connector, per dimension
 * (`repo`: a repository → e.g. GitHub { repo: 'owner/name' }). Only params a
 * resource declares are applied, and a widget's explicit params always win.
 */
export type ConnectorBinding = { repo?: BindFn } & { [dimension: string]: BindFn | undefined }

/** The common case: one query per value, `params` from that value alone (undefined params are dropped). */
export function perValue(params: (value: BindValue) => Record<string, string | undefined>): BindFn {
  return (values) =>
    values.map((v) => ({
      connection: v.connection,
      params: Object.fromEntries(Object.entries(params(v)).filter((e): e is [string, string] => !!e[1])),
      tags: { [v.dimension]: [v.id] },
    }))
}

/** A native dimension as the manifest declares it (data only — values that come from the API are loaded by `Connector.dimensionValues`). */
export interface NativeDimension {
  /** Local name; the scope key is `<connector id>:<name>`. */
  name: string
  label: string
  /** Label of the "everything" row, e.g. "All targets". */
  allLabel: string
  /** Written for the AI: what the values are and what "*" means. */
  description: string
  /** Fixed values (e.g. production / preview); omit when they come from the API. */
  values?: { id: string; name: string }[]
  /** Dimensions whose selection narrows this one's values, e.g. ["repo"] — pickers reload it when they change. */
  dependsOn?: string[]
}

/**
 * One value of a native dimension. `scope` says where it exists, e.g. a
 * workflow file found in some repositories only: { repo: [ids] } — queries
 * for other repositories skip it (valid tuples only, no 404s).
 */
export interface DimensionValue {
  id: string
  name: string
  scope?: Record<string, string[]>
}

/** Loads a native dimension's values through one connection, for the repositories in the current selection that use it. */
export type DimensionValuesLoader = (ctx: FetchContext & { repos: BindValue[] }) => Promise<DimensionValue[]>

export type Credentials = Record<string, string>

export interface FetchContext {
  credentials?: Credentials
  /** "live" once credentials are saved; connectors serve mock data otherwise. */
  mode: "mock" | "live"
  /** Connection the request runs through (live mode). */
  connection?: string
  /**
   * HTTP for this connection — use it instead of the global `fetch`: GETs share
   * a cache across widgets (revalidated with ETag / If-None-Match), requests per
   * connection are rate-limited, and each widget has a request budget
   * (exceeding it throws a `QueryBudgetError`; let it propagate).
   */
  http?: (url: string | URL, init?: RequestInit) => Promise<Response>
  /**
   * Time window (ISO bounds) of the source, on date field `field` (default: the entity's time field). Fetch
   * every page inside it (stop paging once past `since`); the Portal also
   * filters by it after fetching, so ignoring it is never wrong, only wasteful.
   */
  range?: { field?: string; since?: string; until?: string }
  /** Page oldest-first ("asc") when the widget wants the oldest rows (e.g. PRs open longer than 3 days); default newest-first. */
  order?: "asc" | "desc"
  /**
   * What the widget shows — fetch per-item details (N+1) only for the first `limit` items.
   * `pages: "all"`: the widget aggregates or filters the data, so one page is not enough —
   * follow pagination (within a sane page cap) and set `truncated` when the cap is hit.
   */
  hint?: { limit?: number; pages?: "first" | "all" }
}

/** Thrown by `ctx.http` once a widget used up its request budget; connectors must not swallow it. */
export class QueryBudgetError extends Error {
  override name = "QueryBudgetError"
}

export const isQueryBudgetError = (err: unknown): err is QueryBudgetError => err instanceof Error && err.name === "QueryBudgetError"

/**
 * What a fetch returns. `truncated`: the provider has more items than this one
 * page (counts built on `data` are lower bounds — stat cards show "30+").
 * Connectors may also return a bare array (= complete).
 */
export interface FetchResult {
  data: AnyEntity[]
  truncated?: boolean
}

/** Cap on pages a connector follows for `pages: "all"`; past it the result is `truncated`. */
export const MAX_PAGES = 10

export interface Connector {
  manifest: ConnectorManifest
  bind?: ConnectorBinding
  /** Loaders for native dimensions whose values come from the provider (by dimension name). */
  dimensionValues?: Record<string, DimensionValuesLoader>
  fetch(resource: string, params: Record<string, string>, ctx: FetchContext): Promise<AnyEntity[] | FetchResult>
  /**
   * Fills the resource's `enriched` fields for these items (all read through
   * `ctx.connection`), after the Portal filtered and sorted them — so per-item
   * requests are spent on rows that are shown. Returns the items, updated.
   * Let `QueryBudgetError` propagate.
   */
  enrich?(resource: string, items: Entity[], ctx: FetchContext): Promise<Entity[]>
}

export const toFetchResult = (r: AnyEntity[] | FetchResult): FetchResult => (Array.isArray(r) ? { data: r } : r)

/**
 * A record of a declared entity kind: the common fields plus the declared ones
 * (flat values — strings, numbers; dates as ISO 8601 with a zone). No `origin`:
 * BoDash sets it after fetching.
 */
export type CustomEntity = { kind: string; id: string; provider: string; url?: string; refs?: string[] } & { [field: string]: unknown }
/** What a connector returns: built-in entities or records of a declared kind. */
export type AnyEntity = Entity | CustomEntity

/**
 * Something the user should know about a widget's data — one shape for every
 * kind, with where it comes from (connector, later connection / dimension value).
 * - truncated: the provider has more than one page; counts are lower bounds
 * - unbound: a repository in scope has no identifiers for the connector
 * - fetch-failed: one target failed; the rest of the data is still shown
 * - invalid-data: records or values did not match the entity kind (wrong type → value dropped, no id / time → record dropped, unknown enum value → kept)
 * Reserved for scope dimensions: dimension-ignored, stale-value, query-limit.
 */
export interface DataWarning {
  kind: "truncated" | "unbound" | "fetch-failed" | "dimension-ignored" | "stale-value" | "query-limit" | "invalid-data"
  message: string
  connector?: string
  connection?: string
  dimension?: string
  value?: string
}

export function defineConnector(connector: Connector): Connector {
  return connector
}

/** Provider-neutral capabilities: `<entity>:read` per resource + declared extras. */
export function connectorCapabilities(manifest: Pick<ConnectorManifest, "resources" | "capabilities">): string[] {
  return [...new Set([...manifest.resources.map((r) => readCapability(r.entity)), ...(manifest.capabilities ?? [])])]
}

export const readCapability = (entity: string) => `${entity}:read`
