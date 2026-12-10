import "server-only"

import {
  buildCatalog,
  connectorCapabilities,
  effectiveScope,
  readCapability,
  repositoryFromScan,
  scopeKey,
  scopeTargets,
  expandNative,
  dimensionApplies,
  repoValue,
  connectorOfDimension,
  type DimensionValue,
  STALE_AFTER_DAYS,
  type RepoScope,
  type Scope,
  type Connection,
  type ScopeDimensionChoice,
  connectorOfConnection,
  defaultConnectionId,
  mergeCredentials,
  dimensionOf,
  migrateViewInput,
  normalizeScope,
  SHARED_DIMENSIONS,
  type Repository,
  buildDiscovery,
  resolveScanConnectors,
  checkProgressEvent,
  checkScan,
  ScanProgressEventSchema,
  ScanResultSchema,
  summarizeScan,
  type SubmitScanResponse,
  type ScanResult,
  getPrompt,
  PROMPTS,
  ViewSpecSchema,
  requiredConnectors,
  appendItem,
  cardKey,
  cardsOf,
  type CardDef,
  DashboardSchema,
  type DashboardItem,
  type Catalog,
  type CatalogConnector,
  type DataWarning,
  type Entity,
  toFetchResult,
  isQueryBudgetError,
  type ViewSpecInput,
  type ViewSpec,
  type Widget,
  type DataSource,
  type Shape,
  type EntityKindInfo,
  type FieldMeta,
  type InvalidData,
  checkRows,
  describeInvalid,
  mergeInvalid,
  outputFields,
  applyTransform,
  exampleInputs,
  filterRange,
  resolveRange,
  fetchPlan,
  rangeField,
  cachePolicy,
  stableKey,
  authorizeInputQuery,
  SANDBOX_BLOCK,
  summarizeSandboxBlock,
  widgetSources,
  type Range,
  DEMO_SCAN_RESULT,
  checkCatalogWidget,
} from "@bodash/core"
import { isDemo, startDemoSeed } from "./demo"
import { store } from "./store"

export { isDemo, store }
import { createHash } from "node:crypto"
import { connectionHttp, newBudget, type Budget } from "./http"
import { checkSandboxWidget, getSandboxBlockStore, promotedTo, sandboxLookup, type SandboxLookup } from "./sandbox"
import { fetchCache, invalidate, widgetCache } from "./source-cache"
import { blockMigrations, blocks, canQuery, connectors, kinds, widgetCatalog } from "./plugins"
import { ownConnectorId, projectNamespace } from "./namespace"

/**
 * Gateway = the Portal's server-side API. Used by pages (directly) and by
 * HTTP routes (which the MCP server calls). No AI here.
 */

export const portalUrl = () => process.env.BODASH_URL ?? "http://localhost:3000"

export async function getCatalog() {
  const [configured, sandboxBlocks] = await Promise.all([store.connections.configuredConnectorIds(), getSandboxBlockStore().list()])
  return buildCatalog(
    connectors.list(),
    blocks.list().map((b) => b.manifest),
    (id) => (configured.has(id) ? "connected" : "not-connected"),
    sandboxBlocks.map(summarizeSandboxBlock),
    promotedTo,
  )
}

// ---- repositories -------------------------------------------------------------

/**
 * The stored scans, their connectors named as this build has them: a proposal the user has built since
 * ("hetzner" → "acme.hetzner") or a renamed connector (`resolveScanConnectors`).
 */
const asBuilt = (scan: ScanResult) => resolveScanConnectors(scan, connectors.list().map((c) => c.manifest.id), connectors.aliases())
const readScans = async () => (await store.scans.list()).map(asBuilt)

/** Repositories found by discovery, newest scan first. */
export async function listRepositories(): Promise<Repository[]> {
  const [scans, connections, { repoConnections }] = await Promise.all([readScans(), store.connections.list(), store.state.get()])
  return scans.map((scan) =>
    repositoryFromScan(scan, (connector) => {
      const picked = repoConnections[scan.repo.id]?.[connector]
      return picked && connections.some((c) => c.id === picked) ? picked : primaryConnection(connector, connections)
    }),
  )
}

/**
 * Save an account from a form:
 * - `connectionId`: update it — blank fields keep their value, except secrets after an address change (`mergeCredentials`);
 * - `name` without `connectionId`: another account → `<connector>:<slug of name>` (unique);
 * - neither: the connector's default connection (first connect).
 */
export async function saveAccount(input: { connectorId: string; connectionId?: string; name?: string; fields: Record<string, string> }) {
  const manifest = connectors.require(input.connectorId).manifest
  const id = manifest.id
  const name = input.name?.trim() || undefined
  const existing = input.connectionId ? await store.connections.get(input.connectionId) : undefined
  if (input.connectionId && existing?.connector !== id) throw new Error(`Unknown connection "${input.connectionId}"`)
  const credentials = mergeCredentials(manifest.credentials, existing?.credentials, input.fields)
  let target = input.connectionId ?? defaultConnectionId(id)
  if (!input.connectionId && name) {
    const taken = new Set((await store.connections.list(id)).map((c) => c.id))
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "account"
    target = `${id}:${slug}`
    for (let n = 2; taken.has(target); n++) target = `${id}:${slug}-${n}`
  }
  return store.connections.save({ id: target, connector: id, name: name ?? existing?.name, credentials })
}

/** Which connection reads a repository for one connector (`undefined` = back to the primary one). */
export async function pickRepoConnection(repoId: string, connectorId: string, connectionId: string | undefined) {
  if (connectionId && (await store.connections.get(connectionId))?.connector !== connectorId) throw new Error(`"${connectionId}" is not a ${connectorId} connection`)
  await store.state.setRepoConnection(repoId, connectorId, connectionId)
}

/** How an account is named in the UI: its name, else the integration's name (+ the id suffix for non-default accounts). */
export function connectionLabel(c: Pick<Connection, "id" | "connector" | "name">): string {
  const base = connectors.get(c.connector)?.manifest.name ?? c.connector
  if (c.name) return c.name
  const suffix = c.id.split(":")[1]
  return suffix === "default" ? base : `${base} · ${suffix}`
}

/**
 * Accounts per integration for the Connections page: label, non-secret field
 * values (never secrets), the primary account and which repositories use each.
 */
export async function connectionsOverview() {
  const [connections, repos, { repoConnections }] = await Promise.all([store.connections.list(), listRepositories(), store.state.get()])
  const byConnector = new Map<string, { id: string; label: string; name?: string; values: Record<string, string>; repos: string[] }[]>()
  for (const c of connections) {
    const manifest = connectors.get(c.connector)?.manifest
    const publicKeys = new Set(manifest?.credentials.filter((f) => !f.secret).map((f) => f.key) ?? [])
    const values = Object.fromEntries(Object.entries(c.credentials).filter(([k]) => publicKeys.has(k)))
    const list = byConnector.get(c.connector) ?? []
    list.push({ id: c.id, label: connectionLabel(c), name: c.name, values, repos: repos.filter((r) => r.bindings[c.connector]?.connection === c.id).map((r) => r.id) })
    byConnector.set(c.connector, list)
  }
  return {
    accounts: (connectorId: string) => byConnector.get(connectorId) ?? [],
    primary: (connectorId: string) => primaryConnection(connectorId, connections),
    picked: (repoId: string, connectorId: string) => !!repoConnections[repoId]?.[connectorId],
  }
}

/** The connection a repository uses unless the user picked another: `<connector>:default` if it exists, else the connector's first one. */
export function primaryConnection(connectorId: string, connections: Pick<Connection, "id" | "connector">[]): string {
  const own = connections.filter((c) => c.connector === connectorId)
  return (own.find((c) => c.id === defaultConnectionId(connectorId)) ?? own[0])?.id ?? defaultConnectionId(connectorId)
}

export async function getRepository(id: string): Promise<Repository | undefined> {
  return (await listRepositories()).find((r) => r.id === id)
}

export interface Freshness {
  stale: boolean
  ageDays?: number
  reason?: string
}

/**
 * Is the scan behind the repository? Age-based, plus — when GitHub is
 * connected — the default branch head compared with the scanned HEAD.
 */
export async function scanFreshness(repo: Repository): Promise<Freshness> {
  const ageDays = repo.scannedAt ? Math.floor((Date.now() - Date.parse(repo.scannedAt)) / 86_400_000) : undefined
  if (repo.headSha && (await store.connections.configuredConnectorIds()).has("github")) {
    try {
      const params = { branch: repo.defaultBranch ?? "" }
      const target = scopeTargets(connectors.require("github"), "commits", { repo: [repo.id] }, [repo], params)[0]
      if (!target) throw new Error("not a GitHub repository")
      const { data } = await fetchResource("github", "commits", { ...target.query.params, ...params }, { connection: target.query.connection })
      const head = data[0]
      if (head?.kind === "commit" && !repo.headSha.startsWith(head.sha))
        return { stale: true, ageDays, reason: `${repo.defaultBranch ?? "default branch"} moved on to ${head.sha} since the scan (${repo.headSha.slice(0, 7)})` }
      if (head) return { stale: false, ageDays }
    } catch {
      // Not a GitHub repo or no access — fall back to age.
    }
  }
  if (ageDays !== undefined && ageDays > STALE_AFTER_DAYS) return { stale: true, ageDays, reason: `scanned ${ageDays} days ago` }
  return { stale: false, ageDays }
}

// ---- views --------------------------------------------------------------------

// No seeding: the dashboard starts empty — views are suggested (Add repository, Browse views), opened and added by the user or created by the AI.
export async function listViews(): Promise<ViewSpec[]> {
  return store.views.list()
}

export async function getView(id: string) {
  return store.views.get(id)
}

export interface ViewRequirement {
  connector: CatalogConnector
  connected: boolean
  /** Capabilities the view uses from this connector. */
  capabilities: string[]
}

function widgetCapabilities(w: Pick<Widget, "source" | "requires">, catalog: Catalog): string[] {
  const entity = w.source && catalog.connectors.find((c) => c.id === w.source!.connector)?.resources.find((r) => r.id === w.source!.resource)?.entity
  return [...(entity ? [readCapability(entity)] : []), ...(w.requires ?? [])]
}

/** Integrations a view (or template) needs and whether each is connected yet. Unknown connectors are skipped — validateView reports them. */
export function viewRequirements(view: Pick<ViewSpecInput, "widgets">, catalog: Catalog): ViewRequirement[] {
  return requiredConnectors(view)
    .map((id) => catalog.connectors.find((c) => c.id === id))
    .filter((c) => c !== undefined)
    .map((connector) => ({
      connector,
      connected: connector.status === "connected",
      capabilities: [
        ...new Set(
          view.widgets
            .filter((w) => w.source?.connector === connector.id)
            .flatMap((w) => widgetCapabilities(w as Widget, catalog))
            .filter((cap) => connector.capabilities.includes(cap)),
        ),
      ],
    }))
}

/** Capabilities usable right now: reads from every connector (sample data until connected), extras only while connected. */
export function grantedCapabilities(catalog: Catalog): Set<string> {
  const granted = new Set<string>()
  for (const c of catalog.connectors) {
    const reads = new Set(c.resources.map((r) => readCapability(r.entity)))
    for (const cap of c.capabilities) if (reads.has(cap) || c.status === "connected") granted.add(cap)
  }
  return granted
}

export function listTemplates(): ViewSpecInput[] {
  return connectors.list().flatMap((c) => c.manifest.templates ?? [])
}

export function findTemplate(id: string) {
  return listTemplates().find((t) => t.id === id)
}

/** Template behind a saved view (legacy views used the template id as their own id). */
export function templateIdOf(view: Pick<ViewSpec, "id" | "templateId">): string | undefined {
  return view.templateId ?? (findTemplate(view.id) ? view.id : undefined)
}

/** Saved views created from a template. */
export function templateInstances(templateId: string, views: ViewSpec[]): ViewSpec[] {
  return views.filter((v) => templateIdOf(v) === templateId)
}

/** Repositories in which any of a template's integrations was found. */
export function templateRepositories(template: Pick<ViewSpecInput, "widgets">, repos: Repository[]): Repository[] {
  const needs = requiredConnectors(template)
  return repos.filter((r) => needs.some((c) => r.integrations.includes(c)))
}

// ---- native dimensions -------------------------------------------------------------

/** A native dimension's manifest entry by scope key ('github:workflow'). */
export function nativeDimension(key: string) {
  const connectorId = connectorOfDimension(key)
  return connectorId ? connectors.get(connectorId)?.manifest.dimensions?.find((d) => d.name === key.slice(connectorId.length + 1)) : undefined
}

const allNativeDimensionKeys = () => connectors.list().flatMap((c) => (c.manifest.dimensions ?? []).map((d) => `${c.manifest.id}:${d.name}`))

export const dimensionLabel = (key: string) => nativeDimension(key)?.label ?? key

/**
 * Values of a native dimension for a scope: the manifest's fixed values, or
 * loaded from the provider through each connection for the repositories in
 * the scope's selection (cascade on `repo` / `connection`). Goes through the
 * connection's HTTP cache; a connection that fails contributes nothing.
 */
export async function nativeDimensionValues(key: string, scope: Scope | undefined, repos: Repository[]): Promise<DimensionValue[]> {
  const def = nativeDimension(key)
  if (!def) return []
  if (def.values) return def.values
  const connectorId = connectorOfDimension(key)!
  const loader = connectors.get(connectorId)?.dimensionValues?.[def.name]
  if (!loader) return []
  const repoScope = dimensionOf(scope, "repo")
  const connScope = dimensionOf(scope, "connection")
  const connections = (await store.connections.list(connectorId)).filter((c) => connScope === "*" || connScope.includes(c.id))
  const picked = (repoScope === "*" ? repos.filter((r) => r.integrations.includes(connectorId)) : repos.filter((r) => repoScope.includes(r.id))).map((r) => repoValue(r, connectorId))
  const lists = await Promise.all(
    connections.map((c) => {
      const mine = picked.filter((v) => v.connection === c.id)
      if (!mine.length) return Promise.resolve([])
      return loader({ credentials: c.credentials, mode: "live", connection: c.id, http: connectionHttp(c.id, c.credentials, newBudget()), repos: mine }).catch(() => [])
    }),
  )
  const byId = new Map<string, DimensionValue>()
  for (const v of lists.flat()) {
    const seen = byId.get(v.id)
    if (!seen) byId.set(v.id, { ...v, scope: v.scope && Object.fromEntries(Object.entries(v.scope).map(([k, ids]) => [k, [...ids]])) })
    else if (seen.scope && v.scope) for (const [k, ids] of Object.entries(v.scope)) seen.scope[k] = [...new Set([...(seen.scope[k] ?? []), ...ids])]
  }
  return [...byId.values()]
}

/** One native dimension as a picker shows it, its values for the current selection. */
export async function nativeDimensionChoice(key: string, scope: Scope | undefined, repos?: Repository[]): Promise<ScopeDimensionChoice | undefined> {
  const def = nativeDimension(key)
  if (!def) return undefined
  const values = await nativeDimensionValues(key, scope, repos ?? (await listRepositories()))
  return {
    id: key,
    label: def.label,
    allLabel: def.allLabel,
    dependsOn: def.dependsOn,
    values: values.map((v) => ({ id: v.id, name: v.name, ...(v.scope?.repo && v.id !== v.name ? { hint: v.id } : {}) })),
  }
}

/**
 * The dimensions a view (or template) can be scoped by, with their values:
 * every scanned repository (those using its integrations first, with a hint)
 * and the connections of its integrations. Pickers show only those with 2+ values.
 */
export async function scopeDimensions(view: Pick<ViewSpecInput, "widgets">, scope?: Scope): Promise<ScopeDimensionChoice[]> {
  const needs = requiredConnectors(view)
  const nameOf = (c: string) => connectors.get(c)?.manifest.name ?? c
  const [repos, connections] = await Promise.all([listRepositories(), store.connections.list()])
  const native = await Promise.all(
    connectors
      .list()
      .filter((c) => needs.includes(c.manifest.id))
      .flatMap((c) => (c.manifest.dimensions ?? []).map((d) => nativeDimensionChoice(`${c.manifest.id}:${d.name}`, scope, repos))),
  )
  return [
    {
      id: "repo",
      label: "Repositories",
      allLabel: "All repositories",
      values: repos
        .map((r) => {
          const uses = needs.filter((c) => r.integrations.includes(c)).map(nameOf)
          return { id: r.id, name: r.name, ...(uses.length ? { hint: `uses ${uses.join(", ")}` } : {}) }
        })
        .sort((a, b) => Number(!a.hint) - Number(!b.hint)),
    },
    {
      id: "connection",
      label: "Accounts",
      allLabel: "All accounts",
      values: connections
        .filter((c) => needs.includes(c.connector))
        .map((c) => ({ id: c.id, name: connectionLabel(c), hint: nameOf(c.connector) })),
    },
    ...native.filter((d) => d !== undefined),
  ]
}

/** What the "Add to dashboard" dialog offers for a template: its scope dimensions and its cards. */
export async function addViewOptions(templateId: string) {
  const template = findTemplate(templateId)
  if (!template) return undefined
  const cards = cardsOf(ViewSpecSchema.parse(template)).map((c) => ({
    id: c.id,
    title: c.title,
    size: c.size,
    widgets: c.widgets.map((w) => ({ block: w.block, w: w.layout?.w ?? 12 })),
  }))
  return { dimensions: await scopeDimensions(template), cards }
}

/**
 * Add a template with a scope (everything when omitted) and pin the chosen
 * cards (`cards` omitted = its main card, `[]` = none). Same template + same
 * scope → the existing view; the chosen cards are pinned on it.
 */
/** `by` = who adds it (a user id), kept as the view's author where the store has authors. */
export async function instantiateTemplate(templateId: string, input?: Scope, opts: { cards?: string[] } = {}, by?: string): Promise<{ view: ViewSpec; created: boolean }> {
  const template = findTemplate(templateId)
  if (!template) throw new Error(`Unknown template "${templateId}"`)
  const views = await listViews()
  const scope = normalizeScope(input)
  const key = scopeKey(scope)
  const existing = templateInstances(templateId, views).find((v) => scopeKey(v.scope) === key)
  let view = existing
  if (!view) {
    const result = await validateView({ ...template, scope })
    if ("errors" in result) throw new Error(result.errors.join("\n"))
    const taken = new Set(views.map((v) => v.id))
    // Another instance may take the same id meanwhile: create refuses it, try the next one.
    for (let n = 1; !view; n++) {
      const id = n === 1 ? template.id : `${template.id}-${n}`
      if (!taken.has(id)) view = await store.views.create({ ...result.view, id, templateId, createdBy: "template" }, by)
    }
  }
  const cardIds = opts.cards ?? (existing ? [] : [viewCards(view)[0]!.id])
  for (const cardId of cardIds) {
    const pinned = await pinCard(view.id, cardId)
    if ("errors" in pinned) throw new Error(pinned.errors.join("\n"))
  }
  return { view, created: !existing }
}

/** Change dimensions of a saved view's default scope ('*' = everything). Widgets that set a dimension themselves keep theirs. */
export async function setViewScope(viewId: string, patch: Scope, by?: string) {
  const view = await store.views.get(viewId)
  if (!view) return { errors: [`unknown view "${viewId}"`] }
  const result = await validateView({ ...view, scope: normalizeScope({ ...view.scope, ...patch }) }, view)
  if ("errors" in result) return result
  return { view: await store.views.save(result.view, by) }
}

/** Repositories a view reads from, across all widgets ('*' entries resolve to the repos that use the widget's connector). */
export function viewRepositories(view: Pick<ViewSpec, "widgets" | "scope">, repos: Repository[]): Repository[] {
  const ids = new Set<string>()
  for (const w of view.widgets)
    for (const [, source] of widgetSources(w)) {
      const scope = dimensionOf(effectiveScope(source.scope, view.scope), "repo")
      for (const r of repos) if (scope === "*" ? r.integrations.includes(source.connector) : scope.includes(r.id)) ids.add(r.id)
    }
  return repos.filter((r) => ids.has(r.id))
}

/**
 * Whether one widget fits the current catalog: its block and props, its
 * source's connector and resource, range and transform (fields exist, types
 * fit), the block's shapes and the fields its props point at. Used when a
 * view is saved and again when a saved widget is opened — a widget that no
 * longer fits (a field or block changed) says so instead of failing later.
 */
export function checkWidget(w: Widget, sandbox: SandboxLookup = new Map()): string[] {
  if (w.block === SANDBOX_BLOCK) return checkSandboxWidget(w, sandbox)
  return checkCatalogWidget(w, widgetCatalog)
}

/**
 * Validates a view against the catalog (unknown blocks/connectors/resources/capabilities) and the scanned repositories.
 * With `existing` (the stored version, on update) a widget that did not change is not checked against the catalog
 * again: one that no longer fits — say its extension is switched off — must not stop the others from being saved;
 * it keeps showing "Widget needs updating" until someone changes it.
 */
export async function validateView(input: unknown, existing?: ViewSpec): Promise<{ view: ViewSpec } | { errors: string[] }> {
  // Agents with an older prompt may still send `source.repos` / `scope.repos` / `card`.
  const parsed = ViewSpecSchema.safeParse(migrateViewInput(input, blockMigrations))
  if (!parsed.success) return { errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }
  const errors: string[] = []
  const known = new Set(connectors.list().flatMap((c) => connectorCapabilities(c.manifest)))
  const repoIds = new Set((await listRepositories()).map((r) => r.id))
  const connectorIds = new Set(connectors.list().map((c) => c.manifest.id))
  const checkScope = (where: string, scope: Scope | undefined) => {
    for (const [dim, value] of Object.entries(scope ?? {})) {
      if (!(SHARED_DIMENSIONS as readonly string[]).includes(dim)) {
        const def = nativeDimension(dim)
        if (!def) {
          errors.push(`${where}.${dim}: unknown dimension (known: ${[...SHARED_DIMENSIONS, ...allNativeDimensionKeys()].join(", ")})`)
          continue
        }
        if (def.values && value && value !== "*")
          for (const id of value) if (!def.values.some((v) => v.id === id)) errors.push(`${where}.${dim}: unknown value "${id}" (values: ${def.values.map((v) => v.id).join(", ")})`)
        continue
      }
      if (!value || value === "*") continue
      for (const id of value) {
        if (dim === "repo" && !repoIds.has(id)) errors.push(`${where}.repo: unknown repository "${id}" — use ids from list_repositories or "*"`)
        if (dim === "connection" && !connectorIds.has(connectorOfConnection(id)))
          errors.push(`${where}.connection: "${id}" is not '<connector>:<name>' of a known connector (e.g. "${defaultConnectionId("github")}")`)
      }
    }
  }
  checkScope("scope", parsed.data.scope)
  const cardIds = new Set<string>()
  for (const c of parsed.data.cards ?? []) {
    if (cardIds.has(c.id)) errors.push(`cards: duplicate card id "${c.id}"`)
    cardIds.add(c.id)
  }
  const all = [
    ...parsed.data.widgets.map((w) => ({ w, at: `widget ${w.id}`, key: `/${w.id}` })),
    ...(parsed.data.cards ?? []).flatMap((c) => c.widgets.map((w) => ({ w, at: `card ${c.id} widget ${w.id}`, key: `${c.id}/${w.id}` }))),
  ]
  const stored = new Map<string, string>([
    ...(existing?.widgets ?? []).map((w): [string, string] => [`/${w.id}`, JSON.stringify(w)]),
    ...(existing?.cards ?? []).flatMap((c) => c.widgets.map((w): [string, string] => [`${c.id}/${w.id}`, JSON.stringify(w)])),
  ])
  const sandbox = await sandboxLookup(all.map(({ w }) => w))
  for (const { w, at, key } of all) {
    const unchanged = stored.get(key) === JSON.stringify(w)
    if (!unchanged) errors.push(...checkWidget(w, sandbox).map((e) => `${at}: ${e}`))
    for (const [name, source] of widgetSources(w)) checkScope(`${at}: ${name === "main" ? "source" : `sources.${name}`}.scope`, source.scope)
    if (!unchanged)
      for (const cap of w.requires ?? [])
        if (!known.has(cap)) errors.push(`${at}: no connector provides capability "${cap}" (known: ${[...known].join(", ")})`)
  }
  return errors.length ? { errors } : { view: parsed.data }
}

/** Hard cap on queries one widget fans out to (one per repository for GitHub); the rest is skipped with a `query-limit` warning. */
export const MAX_QUERIES_PER_WIDGET = 20

/**
 * One request through one connection (default: the connector's default
 * connection). Live once that connection exists; connectors serve mock data
 * otherwise. `sample: true` serves sample data even when connected (template previews).
 * HTTP goes through the connection's shared cache, rate limit and the caller's `budget`.
 */
export async function fetchResource(
  connectorId: string,
  resource: string,
  params: Record<string, string> = {},
  opts: { connection?: string; sample?: boolean; budget?: Budget; hint?: FetchHint; range?: FetchRange; order?: "asc" | "desc" } = {},
) {
  const connector = connectors.require(connectorId)
  const connection = opts.connection ?? defaultConnectionId(connectorId)
  const credentials = opts.sample ? undefined : (await store.connections.get(connection))?.credentials
  const mode: "mock" | "live" = credentials ? "live" : "mock"
  const http = connectionHttp(connection, credentials, opts.budget ?? newBudget())
  const { data: raw, truncated = false } = toFetchResult(await connector.fetch(resource, params, { credentials, mode, connection, http, hint: opts.hint, range: opts.range, order: opts.order }))
  // Every record against its entity kind: wrong values dropped, records without id / time dropped (counted), unknown enum values kept.
  const kind = resourceKind(connectorId, resource)
  if (!kind) return { data: raw as Entity[], truncated, mode, connection, connected: !!credentials, unknownEnum: {}, sampleErrors: [] as string[] }
  const sampleErrors = mode === "live" && firstLiveSample(connectorId, resource, connection, kind) ? checkRows(raw.slice(0, STRICT_SAMPLE), kind, "strict").errors : []
  const checked = checkRows(raw, kind, "lenient")
  return { data: checked.rows as unknown as Entity[], truncated, mode, connection, connected: !!credentials, invalid: checked.invalid, unknownEnum: checked.unknownEnum, sampleErrors }
}

/** The entity kind a connector's resource maps to (built-in or declared). */
export function resourceKind(connectorId: string, resource: string): EntityKindInfo | undefined {
  const entity = connectors.get(connectorId)?.manifest.resources.find((r) => r.id === resource)?.entity
  return entity ? kinds.get(entity) : undefined
}

/**
 * `BODASH_DATA_CHECK=strict` (the `bodash dev` profile): the first live fetch of each resource through a connection
 * (and declaration) also checks a sample strictly, so the AI building a connector sees where its mapping and the real API differ.
 */
const STRICT_SAMPLE = 20
const sampled = new Set<string>()
function firstLiveSample(connectorId: string, resource: string, connection: string, kind: EntityKindInfo): boolean {
  if (process.env.BODASH_DATA_CHECK !== "strict") return false
  const key = `${connectorId}/${resource}/${connection}/${kind.hash}`
  if (sampled.has(key)) return false
  sampled.add(key)
  return true
}

/** Warnings about records that did not match their kind. */
function invalidDataWarnings(connector: string, connection: string | undefined, r: { invalid?: InvalidData; unknownEnum: Record<string, string[]>; sampleErrors: string[] }): DataWarning[] {
  const out: DataWarning[] = []
  const message = describeInvalid(r.invalid, r.unknownEnum)
  if (message) out.push({ kind: "invalid-data", connector, ...(connection && { connection }), message })
  if (r.sampleErrors.length)
    out.push({
      kind: "invalid-data",
      connector,
      ...(connection && { connection }),
      message: `Live sample does not match the entity kind (strict check, BODASH_DATA_CHECK=strict): ${r.sampleErrors.slice(0, 10).join("; ")}${r.sampleErrors.length > 10 ? `; … ${r.sampleErrors.length - 10} more` : ""}`,
    })
  return out
}

type FetchHint = { limit?: number; pages?: "first" | "all" }
type FetchRange = { field?: string; since?: string; until?: string }


export interface ScopedFetch {
  data: Entity[]
  mode: "mock" | "live"
  /** Repositories the data came from (empty = not repository-bound). */
  repos: Repository[]
  /** Some source had more than one page — counts over `data` are lower bounds. */
  truncated: boolean
  /** Truncated pages, per-repository failures, repos that cannot be bound; the rest of the data is still shown. */
  warnings: DataWarning[]
  /** What did not match the entity kind and was dropped (values per field, records without id / time). */
  invalid?: InvalidData
}

const truncatedWarning = (connector: string, name: string, repo?: Repository): DataWarning => ({
  kind: "truncated",
  connector,
  ...(repo ? { dimension: "repo", value: repo.id } : {}),
  message: `${repo ? `${repo.name}: ` : ""}${name} has more items than were fetched — counts are lower bounds`,
})

/** Marks where each entity came from (connection + scope values), so the UI can tell rows of different repositories apart. */
const withOrigin = (data: Entity[], connection: string, tags: Record<string, string[]>): Entity[] => data.map((e) => ({ ...e, origin: { connection, tags } }))

/**
 * Fetch a data source across its scope and merge the results (newest first).
 * The connector's `bind` turns the scope into queries (each with its
 * connection); sample data is not repository-specific, so mock mode fetches once.
 * Problems come back as `warnings` — the rest of the data is still shown.
 */
export async function fetchScoped(
  source: { connector: string; resource: string; params?: Record<string, string> },
  scope: Scope,
  repos: Repository[],
  opts: { sample?: boolean; hint?: FetchHint; range?: FetchRange; order?: "asc" | "desc" } = {},
): Promise<ScopedFetch> {
  const connector = connectors.require(source.connector)
  const name = connector.manifest.name
  const params = source.params ?? {}
  const budget = newBudget()
  const warnings: DataWarning[] = []
  const connections = opts.sample ? [] : await store.connections.list(source.connector)
  const live = connections.length > 0

  // Stored values that no longer exist: say so instead of silently dropping them.
  const repoScope = dimensionOf(scope, "repo")
  if (repoScope !== "*")
    for (const id of repoScope)
      if (!repos.some((r) => r.id === id)) warnings.push({ kind: "stale-value", connector: source.connector, dimension: "repo", value: id, message: `Repository ${id} is no longer scanned — pick repositories again` })
  const connScope = dimensionOf(scope, "connection")
  if (live && connScope !== "*")
    for (const id of connScope.filter((c) => connectorOfConnection(c) === source.connector))
      if (!connections.some((c) => c.id === id)) warnings.push({ kind: "stale-value", connector: source.connector, dimension: "connection", value: id, message: `Connection ${id} does not exist` })

  // A repository bound to a connection that is gone reads through the connector's primary one instead of silently going mock.
  const primary = primaryConnection(source.connector, connections)
  const targets = (live ? scopeTargets(connector, source.resource, scope, repos, params) : []).map((t) =>
    connections.some((c) => c.id === t.query.connection) ? t : { ...t, query: { ...t.query, connection: primary } },
  )
  const unbindable = targets.filter((t) => !Object.keys(t.query.params).length && !t.ignored)
  const ignored = repoScope !== "*" && targets.length > 0 && targets.every((t) => t.ignored)
  let bindable = targets.filter((t) => Object.keys(t.query.params).length)
  const label = (t: { repos: Repository[]; query: { connection: string } }) => t.repos.map((r) => r.name).join(", ") || t.query.connection

  if (ignored)
    warnings.push({ kind: "dimension-ignored", connector: source.connector, dimension: "repo", message: `${name} ${source.resource} does not filter by repository — showing everything the connection can see` })
  else
    for (const t of unbindable)
      for (const r of t.repos)
        warnings.push({ kind: "unbound", connector: source.connector, connection: t.query.connection, dimension: "repo", value: r.id, message: `${r.name}: no ${name} identifiers from the scan` })
  if (!bindable.length) {
    if (!live) {
      const r = await fetchResource(source.connector, source.resource, params, { ...opts, budget })
      if (r.truncated) warnings.push(truncatedWarning(source.connector, name))
      warnings.push(...invalidDataWarnings(source.connector, undefined, r))
      return { data: r.data, mode: r.mode, repos: [], truncated: r.truncated, warnings, ...(r.invalid && { invalid: r.invalid }) }
    }
    // Nothing repository-bound (e.g. Vercel deployments without a project): one account-wide request per connection in scope.
    const inScope = connections.filter((c) => connScope === "*" || connScope.includes(c.id))
    if (!inScope.length) throw new Error(`${name}: nothing in scope reads through ${connScope === "*" ? "any connection" : connScope.join(", ")}`)
    bindable = inScope.map((c) => ({ query: { connection: c.id, params: {}, tags: {} }, repos: [], ignored: false }))
  }

  // Native dimensions: every query × every picked value (valid tuples only); dimensions this source cannot filter by are reported.
  const loaded = new Map<string, DimensionValue[]>()
  for (const [key, value] of Object.entries(normalizeScope(scope) ?? {})) {
    if (!dimensionApplies(connector, source.resource, key, params) || !connector.dimensionValues?.[key.split(":")[1]!]) continue
    const values = await nativeDimensionValues(key, scope, repos)
    loaded.set(key, values)
    for (const id of value as string[])
      if (!values.some((v) => v.id === id))
        warnings.push({ kind: "stale-value", connector: source.connector, dimension: key, value: id, message: `${id} is not in ${dimensionLabel(key)} of the repositories in scope` })
  }
  const native = expandNative(connector, source.resource, bindable, scope, params, (key) => loaded.get(key))
  for (const key of native.ignored)
    warnings.push({ kind: "dimension-ignored", connector: source.connector, dimension: key, message: `${name} ${source.resource} does not filter by ${dimensionLabel(key).toLowerCase()} — showing all` })
  bindable = native.targets
  if (!bindable.length) return { data: [], mode: "live", repos: [], truncated: false, warnings }

  if (bindable.length > MAX_QUERIES_PER_WIDGET) {
    const skipped = bindable.slice(MAX_QUERIES_PER_WIDGET)
    bindable = bindable.slice(0, MAX_QUERIES_PER_WIDGET)
    warnings.push({ kind: "query-limit", connector: source.connector, message: `Showing ${MAX_QUERIES_PER_WIDGET} of ${MAX_QUERIES_PER_WIDGET + skipped.length} ${name} queries — skipped: ${skipped.map(label).join(", ")}. Narrow the scope.` })
  }


  const results = await Promise.allSettled(
    bindable.map((t) => fetchResource(source.connector, source.resource, { ...t.query.params, ...params }, { connection: t.query.connection, budget, hint: opts.hint, range: opts.range, order: opts.order })),
  )
  const data: Entity[] = []
  const ok: Repository[] = []
  let succeeded = 0
  let truncated = false
  let invalid: InvalidData | undefined
  results.forEach((r, i) => {
    const t = bindable[i]!
    if (r.status === "fulfilled") {
      data.push(...withOrigin(r.value.data, t.query.connection, t.query.tags))
      ok.push(...t.repos)
      succeeded++
      invalid = mergeInvalid(invalid, r.value.invalid)
      warnings.push(...invalidDataWarnings(source.connector, t.query.connection, r.value))
      if (r.value.truncated) {
        truncated = true
        warnings.push({ ...truncatedWarning(source.connector, name, t.repos[0]), connection: t.query.connection })
      }
    } else
      warnings.push({
        kind: isQueryBudgetError(r.reason) ? "query-limit" : "fetch-failed",
        connector: source.connector,
        connection: t.query.connection,
        ...(t.repos.length === 1 ? { dimension: "repo", value: t.repos[0]!.id } : {}),
        message: `${label(t)}: ${(r.reason as Error).message}`,
      })
  })
  if (!succeeded) throw new Error(warnings.map((w) => w.message).join("\n"))
  // Newest first across queries, on the kind's time field (records without a valid one were dropped by the check).
  const timeField = resourceKind(source.connector, source.resource)?.timeField
  const timeOf = (e: Entity) => (timeField ? Date.parse(String((e as unknown as Record<string, unknown>)[timeField])) || 0 : 0)
  if (results.length > 1 && timeField) data.sort((a, b) => timeOf(b) - timeOf(a))
  return { data, mode: "live", repos: ok, truncated, warnings, ...(invalid && { invalid }) }
}

/** A source's data after range and transform: `data` = the list (shape list), `rows` = the transform's output for any shape. */
export interface SourceData extends ScopedFetch {
  shape: Exclude<Shape, "table">
  rows: unknown[]
  /** Records fetched inside the range, before the transform. */
  recordCount: number
  /** When the data was fetched (ms) — served from the source cache until its TTL, then stale while refreshing. */
  fetchedAt: number
  /** Older than the source's TTL; a refresh runs in the background. */
  stale: boolean
}

const credentialsHash = (credentials: unknown) => createHash("sha256").update(JSON.stringify(credentials ?? {})).digest("hex").slice(0, 16)

/**
 * Fetch a source across its scope, keep its range and run its transform —
 * what a widget renders. Range and transform make connectors page through
 * everything (up to their page cap) instead of returning one page.
 */
export async function readSource(
  source: DataSource,
  scope: Scope,
  repos: Repository[],
  opts: { sample?: boolean; limit?: number; tags?: string[]; force?: boolean } = {},
): Promise<SourceData> {
  const connector = connectors.require(source.connector)
  const connections = opts.sample ? [] : await store.connections.list(source.connector)
  // Everything that changes the result is in the keys: the scope, the repositories' bindings and the credentials they read
  // through (as a hash only), plus the recipe (L1) or the fetch plan (L2).
  const { refresh, ...recipe } = source
  const base = {
    scope,
    sample: !!opts.sample,
    repos: repos.map((r) => [r.id, r.bindings]),
    connections: connections.map((c) => [c.id, credentialsHash(c.credentials)]),
    // Rows are checked against the entity kind before they are cached: a changed declaration must not get rows checked against the old one.
    kind: resourceKind(source.connector, source.resource)?.hash ?? null,
  }
  const caching: SourceCaching = { base, policy: cachePolicy(refresh?.ttl ?? connector.manifest.cache?.ttl), tags: opts.tags ?? [], force: opts.force }
  const hit = await widgetCache.cached(stableKey({ ...base, recipe, limit: opts.limit }), caching.policy, () => computeSource(source, scope, repos, opts, caching), {
    tags: caching.tags,
    force: opts.force,
  })
  return { ...hit.value, fetchedAt: hit.fetchedAt, stale: hit.stale }
}

interface SourceCaching {
  base: Record<string, unknown>
  policy: ReturnType<typeof cachePolicy>
  tags: string[]
  force?: boolean
}

/**
 * fetchScoped through the shared fetch cache (L2): widgets whose fetch plan
 * is the same (connector, resource, params, scope, range and time bounds,
 * order, pages) share one fetch — also while it is still running. Raw
 * range / where specs are keyed, not resolved times, so relative bounds
 * ("-3d") match across widgets.
 */
async function fetchShared(source: DataSource, scope: Scope, repos: Repository[], plan: Parameters<typeof fetchScoped>[3], caching: SourceCaching, timeField?: string) {
  const bounds = timeField ? (source.transform?.where ?? []).filter((w) => w.field === timeField) : []
  const key = stableKey({
    ...caching.base,
    connector: source.connector,
    resource: source.resource,
    params: source.params ?? {},
    range: source.range ?? null,
    bounds,
    order: plan?.order ?? "desc",
    pages: plan?.hint?.pages ?? "first",
  })
  return (await fetchCache.cached(key, caching.policy, () => fetchScoped(source, scope, repos, plan), { tags: caching.tags, force: caching.force })).value
}

/** Rows enriched before the transform when it filters / groups / sorts by an enriched field (one request per row). */
const ENRICH_BEFORE_TRANSFORM_MAX = 50
/** Rows enriched after the transform when the widget does not say how many it shows. */
const DEFAULT_SHOWN = 10

/** Fields a transform reads (where, groupBy, aggregate, sort). */
function transformFields(t: DataSource["transform"]): Set<string> {
  const fields = new Set<string>()
  for (const w of t?.where ?? []) fields.add(w.field)
  if (t?.groupBy) fields.add(t.groupBy.field)
  for (const a of t?.aggregate ?? []) {
    if (a.field) fields.add(a.field)
    for (const w of a.where ?? []) fields.add(w.field)
  }
  if (t?.sort) fields.add(t.sort.replace(/^-/, ""))
  return fields
}

/**
 * Fills a resource's per-item fields (e.g. GitHub CI checks) for these rows,
 * each group through the connection it was read with. Sample rows (no origin)
 * are left as they are. Failures become warnings; the rows stay.
 */
async function enrichRows(connectorId: string, resource: string, rows: Entity[], fields: string[], warnings: DataWarning[]): Promise<Entity[]> {
  const connector = connectors.require(connectorId)
  if (!connector.enrich || !rows.length) return rows
  const budget = newBudget()
  const groups = new Map<string, number[]>()
  rows.forEach((r, i) => {
    const c = r.origin?.connection
    if (c) groups.set(c, [...(groups.get(c) ?? []), i])
  })
  const out = [...rows]
  await Promise.all(
    [...groups].map(async ([connection, idx]) => {
      try {
        const credentials = (await store.connections.get(connection))?.credentials
        if (!credentials) return
        const done = await connector.enrich!(resource, idx.map((i) => rows[i]!), { credentials, mode: "live", connection, http: connectionHttp(connection, credentials, budget) })
        done.forEach((e, k) => (out[idx[k]!] = { ...e, origin: rows[idx[k]!]!.origin }))
      } catch (err) {
        warnings.push({
          kind: isQueryBudgetError(err) ? "query-limit" : "fetch-failed",
          connector: connectorId,
          connection,
          message: `${connector.manifest.name}: ${fields.join(", ")} not fetched — ${(err as Error).message}`,
        })
      }
    }),
  )
  return out
}

/** Drops the cached data of a view's sources — the next render fetches again. */
export const invalidateView = (viewId: string) => invalidate(`view:${viewId}`)

async function computeSource(
  source: DataSource,
  scope: Scope,
  repos: Repository[],
  opts: { sample?: boolean; limit?: number },
  caching: SourceCaching,
): Promise<Omit<SourceData, "fetchedAt" | "stale">> {
  const now = Date.now()
  connectors.require(source.connector)
  const kind = resourceKind(source.connector, source.resource)
  if (!kind) {
    const fetched = await fetchShared(source, scope, repos, { sample: opts.sample }, caching)
    return { ...fetched, shape: "list", rows: fetched.data, recordCount: fetched.data.length }
  }
  const range = resolveRange(source.range, now)
  // The window and paging order follow from range + where, so a page cap drops the rows the widget needs least.
  const plan = fetchPlan(kind, source, now)
  // Every page (up to the cap) only when the result depends on all of them: a range, a time bound from where, or groupBy / aggregate.
  // A plain filter (status in [failure]) reads the newest page, like a list would, and says "N+" when there is more.
  const all = !!(source.range || plan.range.since || plan.range.until || source.transform?.groupBy || source.transform?.aggregate)
  const fetched = await fetchShared(
    source,
    scope,
    repos,
    { sample: opts.sample, range: plan.range, order: plan.order, hint: { limit: source.transform?.limit ?? opts.limit, pages: all ? "all" : "first" } },
    caching,
    plan.range.field,
  )
  let inRange = filterRange(fetched.data, rangeField(kind, source.range), range)
  const recordCount = inRange.length
  const warnings = [...fetched.warnings]

  // Per-item fields (N+1) are fetched for the rows that are shown — after the transform — unless the transform itself reads them.
  const enriched = connectors.require(source.connector).manifest.resources.find((r) => r.id === source.resource)?.enriched ?? []
  const before = enriched.some((f) => transformFields(source.transform).has(f))
  if (before) {
    const head = await enrichRows(source.connector, source.resource, inRange.slice(0, ENRICH_BEFORE_TRANSFORM_MAX), enriched, warnings)
    if (inRange.length > ENRICH_BEFORE_TRANSFORM_MAX)
      warnings.push({
        kind: "query-limit",
        connector: source.connector,
        message: `${enriched.join(", ")} fetched for ${ENRICH_BEFORE_TRANSFORM_MAX} of ${inRange.length} records only — the transform uses ${enriched.length === 1 ? "it" : "them"}; narrow the range`,
      })
    inRange = [...head, ...inRange.slice(ENRICH_BEFORE_TRANSFORM_MAX)]
  }
  const showEnriched = async (list: Entity[]) => {
    if (before || !enriched.length) return list
    const shown = opts.limit ?? DEFAULT_SHOWN
    return [...(await enrichRows(source.connector, source.resource, list.slice(0, shown), enriched, warnings)), ...list.slice(shown)]
  }

  if (!source.transform) {
    const data = await showEnriched(inRange)
    return { ...fetched, warnings, data, shape: "list", rows: data, recordCount }
  }
  const out = applyTransform(inRange as unknown as Record<string, unknown>[], source.transform, { kind, now, range, defaultSort: `-${kind.timeField}` })
  if (out.shape !== "list") return { ...fetched, warnings, data: [], shape: out.shape, rows: out.rows, recordCount }
  const data = await showEnriched(out.rows as unknown as Entity[])
  return { ...fetched, warnings, data, shape: "list", rows: data, recordCount }
}

export interface ResolvedWidget {
  widget: Widget
  data: Entity[]
  /** Data shape the source's transform produces (list without one). */
  shape?: Shape
  /** The transform's output (= `data` for lists, series / groups otherwise). */
  rows?: unknown[]
  recordCount?: number
  fetchedAt?: number
  stale?: boolean
  error?: string
  mode?: "mock" | "live"
  scope?: Scope
  /** Repositories the data came from. */
  repos?: Repository[]
  /** Counts over `data` are lower bounds (a source had more than one page). */
  truncated?: boolean
  warnings?: DataWarning[]
  /** Some records or values did not match the entity kind and were dropped. */
  invalid?: InvalidData
  /** Fields of the rows the block gets (the source's output) — formatters pick defaults from their types. */
  fields?: FieldMeta[]
  /** The saved widget no longer fits the catalog (a field, resource or block changed) — nothing was fetched. */
  needsUpdate?: string[]
  /** Capabilities the widget requires that nothing connected provides — the widget is hidden. */
  missing?: string[]
  /** Sandbox widgets: every input's data, by input name (main = `source`). Only these reach the frame. */
  inputs?: Record<string, SandboxInputData>
}

/** One input of a sandbox block as the frame receives it — rows and shape, no credentials or connector state. */
export interface SandboxInputData {
  rows: unknown[]
  shape: Exclude<Shape, "table">
  truncated?: boolean
  warnings?: string[]
}

/** Rows for a frame: entities lose their `origin` (which connection read them). */
const frameRows = (rows: unknown[]) => rows.map((r) => (r && typeof r === "object" && "origin" in r ? (({ origin: _o, ...rest }) => rest)(r as Record<string, unknown>) : r))
const frameInput = (d: SourceData): SandboxInputData => ({ rows: frameRows(d.rows), shape: d.shape, truncated: d.truncated || undefined, warnings: d.warnings?.length ? d.warnings.map((w) => w.message) : undefined })

/** Widgets whose block reads named inputs (sandbox blocks, catalog blocks with `inputs`): every input is read; main is also the block's `rows`. */
async function resolveInputsWidget(
  widget: Widget,
  view: { id?: string; scope?: Scope },
  repos: Repository[],
  sandbox: SandboxLookup,
  sample?: boolean,
): Promise<ResolvedWidget> {
  const scope = widget.source ? effectiveScope(widget.source.scope, view.scope) : undefined
  const needsUpdate = checkWidget(widget, sandbox)
  if (needsUpdate.length) return { widget, scope, data: [], needsUpdate }
  try {
    const tags = view.id ? [`view:${view.id}`] : []
    const read = await Promise.all(widgetSources(widget).map(async ([name, source]) => [name, await readSource(source, effectiveScope(source.scope, view.scope), repos, { sample, tags })] as const))
    const main = read.find(([n]) => n === "main")?.[1] ?? read[0]?.[1]
    const sandboxed = widget.block === SANDBOX_BLOCK
    return {
      widget,
      scope,
      // Sandbox frames get only `inputs`; a catalog block renders main as its rows, like any other.
      data: sandboxed ? [] : (main?.data ?? []),
      ...(!sandboxed && main && { shape: main.shape, rows: main.rows }),
      inputs: Object.fromEntries(read.map(([n, d]) => [n, frameInput(d)])),
      mode: read.some(([, d]) => d.mode === "mock") ? "mock" : main?.mode,
      repos: main?.repos,
      fetchedAt: read.length ? Math.min(...read.map(([, d]) => d.fetchedAt)) : undefined,
      stale: read.some(([, d]) => d.stale),
      truncated: read.some(([, d]) => d.truncated),
      warnings: read.flatMap(([, d]) => d.warnings ?? []),
      invalid: read.reduce<InvalidData | undefined>((acc, [, d]) => mergeInvalid(acc, d.invalid), undefined),
      ...(!sandboxed && widget.source && { fields: sourceFields(widget.source) }),
      recordCount: main?.recordCount,
    }
  } catch (err) {
    return { widget, scope, data: [], error: (err as Error).message }
  }
}

/** Fields of a source's output (its kind's fields for a list, bucket + metrics for a series…). */
function sourceFields(source: DataSource): FieldMeta[] | undefined {
  const kind = resourceKind(source.connector, source.resource)
  return kind ? outputFields(kind, source.transform) : undefined
}

/** `sample: true` renders every widget with mock data and no repositories (previews of templates not on the dashboard). */
/** `scope` replaces the view's scope (e.g. a preview with another selection). */
export async function resolveWidgets(
  view: Pick<ViewSpec, "widgets" | "scope"> & { id?: string },
  opts: { scope?: Scope; catalog?: Catalog; sample?: boolean } = {},
): Promise<ResolvedWidget[]> {
  const [granted, repos] = await Promise.all([(opts.catalog ? Promise.resolve(opts.catalog) : getCatalog()).then(grantedCapabilities), opts.sample ? [] : listRepositories()])
  const viewScope = opts.scope ?? view.scope
  const sandbox = await sandboxLookup(view.widgets)
  return Promise.all(
    view.widgets.map(async (widget): Promise<ResolvedWidget> => {
      const missing = (widget.requires ?? []).filter((c) => !granted.has(c))
      if (missing.length) return { widget, data: [], missing }
      if (widget.block === SANDBOX_BLOCK || blocks.get(widget.block)?.manifest.inputs)
        return resolveInputsWidget(widget, { id: view.id, scope: viewScope }, repos, sandbox, opts.sample)
      if (!widget.source) return { widget, data: [] }
      const scope = effectiveScope(widget.source.scope, viewScope)
      const needsUpdate = checkWidget(widget)
      if (needsUpdate.length) return { widget, scope, data: [], needsUpdate }
      try {
        // Props with the block's defaults (e.g. table pageSize 20): how many rows the widget shows.
        const parsed = blocks.get(widget.block)?.manifest.props.safeParse(widget.props ?? {})
        const p = (parsed?.success ? parsed.data : widget.props ?? {}) as Record<string, unknown>
        const limit = typeof p.limit === "number" ? p.limit : typeof p.pageSize === "number" ? p.pageSize : undefined
        return { widget, scope, fields: sourceFields(widget.source), ...(await readSource(widget.source, scope, repos, { sample: opts.sample, limit, tags: view.id ? [`view:${view.id}`] : [] })) }
      } catch (err) {
        return { widget, scope, data: [], error: (err as Error).message }
      }
    }),
  )
}

/**
 * A widget re-reads one of its own inputs with another range: `portal.query`
 * from a sandbox frame, `useInputQuery` from a catalog block with `query`.
 * Only an input the widget has a source for, only another range (≤ 90 days)
 * — checked here, on the server, whatever the browser sends. Widget ids of
 * cards are `card:<card>:<widget>`.
 */
export async function queryWidgetInput(q: { viewId: string; widgetId: string; input: string; range: Range }): Promise<{ data: SandboxInputData } | { status: number; errors: string[] }> {
  const view = await store.views.get(q.viewId)
  if (!view) return { status: 404, errors: [`unknown view "${q.viewId}"`] }
  const widget = [...view.widgets, ...viewCards(view).flatMap((c) => c.widgets)].find((w) => w.id === q.widgetId)
  const auth = authorizeInputQuery(widget, q, canQuery)
  if (!("source" in auth)) return auth
  const repos = await listRepositories()
  const data = await readSource(auth.source, effectiveScope(auth.source.scope, view.scope), repos, { tags: [`view:${view.id}`] })
  return { data: frameInput(data) }
}

// ---- main dashboard (cards) -----------------------------------------------------

/** A view's cards, first = main; views saved without cards borrow their template's. */
export function viewCards(view: ViewSpec): CardDef[] {
  if (view.cards?.length) return cardsOf(view)
  const id = templateIdOf(view)
  const cards = id ? findTemplate(id)?.cards : undefined
  return cardsOf(cards?.length ? { ...view, cards: ViewSpecSchema.shape.cards.parse(cards) } : view)
}

/** A dashboard item whose card is known: `cardId` filled in (omitted = the view's first card). */
type PlacedItem = DashboardItem & { cardId: string }

function placeItems(items: DashboardItem[], views: ViewSpec[]): PlacedItem[] {
  const byId = new Map(views.map((v) => [v.id, viewCards(v)]))
  const seen = new Set<string>()
  return items.flatMap((i) => {
    const cards = byId.get(i.viewId)
    const card = cards && (i.cardId ? cards.find((c) => c.id === i.cardId) : cards[0])
    if (!card) return []
    const item = { ...i, cardId: card.id }
    if (seen.has(cardKey(item))) return []
    seen.add(cardKey(item))
    return [item]
  })
}

/**
 * Cards on the dashboard; items whose view or card is gone are dropped. Before
 * the dashboard existed every saved view was "on the dashboard" — so until the
 * layout is saved once, every view gets its main card.
 */
export async function getDashboard(): Promise<{ items: PlacedItem[] }> {
  const [dashboard, views] = await Promise.all([store.dashboard.get(), listViews()])
  return { items: dashboardItems(dashboard, views) }
}

function dashboardItems(dashboard: { items: DashboardItem[] } | null, views: ViewSpec[]): PlacedItem[] {
  if (dashboard) return placeItems(dashboard.items, views)
  return views.reduce<PlacedItem[]>((items, v) => {
    const card = viewCards(v)[0]!
    return appendItem(items, { viewId: v.id, cardId: card.id }, card.size) as PlacedItem[]
  }, [])
}

/** Read-modify-write of the dashboard's placed items, atomic in the store (no lost pins across instances). */
async function updateDashboard(fn: (items: PlacedItem[]) => DashboardItem[]): Promise<{ items: DashboardItem[] }> {
  const views = await listViews()
  return store.dashboard.update((current) => ({ items: fn(dashboardItems(current, views)) }))
}

/** Put one of a view's cards on the dashboard (first free slot, sized from `size`); the main card when `cardId` is omitted. No-op when it is there already. */
export async function pinCard(viewId: string, cardId?: string): Promise<{ items: DashboardItem[] } | { errors: string[] }> {
  const view = await store.views.get(viewId)
  if (!view) return { errors: [`unknown view "${viewId}"`] }
  const cards = viewCards(view)
  const card = cardId ? cards.find((c) => c.id === cardId) : cards[0]
  if (!card) return { errors: [`view "${viewId}" has no card "${cardId}" (cards: ${cards.map((c) => c.id).join(", ")})`] }
  const ref = { viewId, cardId: card.id }
  return updateDashboard((items) => (items.some((i) => cardKey(i) === cardKey(ref)) ? items : appendItem(items, ref, card.size)))
}

/** Take a card off the dashboard (the view stays); every card of the view when `cardId` is omitted. */
export async function unpinCard(viewId: string, cardId?: string): Promise<{ items: DashboardItem[] }> {
  return updateDashboard((items) => items.filter((i) => i.viewId !== viewId || (cardId !== undefined && i.cardId !== cardId)))
}

/** Deletes a view and takes its cards off the dashboard. */
export async function removeView(viewId: string): Promise<boolean> {
  const removed = await store.views.delete(viewId)
  if ((await store.dashboard.get())?.items.some((i) => i.viewId === viewId))
    await store.dashboard.update((current) => ({ items: (current?.items ?? []).filter((i) => i.viewId !== viewId) }))
  return removed
}

/** Deletes a connection; repositories that picked it fall back to the connector's primary one. */
export async function removeConnection(connectionId: string): Promise<void> {
  await store.connections.delete(connectionId)
  await store.state.forgetConnection(connectionId)
}

/** Replace the layout. Every item must point at a saved view's card; each card at most once. */
export async function saveDashboardLayout(input: unknown): Promise<{ items: DashboardItem[] } | { errors: string[] }> {
  const parsed = DashboardSchema.safeParse(input)
  if (!parsed.success) return { errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }
  const views = new Map((await listViews()).map((v) => [v.id, v]))
  const errors: string[] = []
  const seen = new Set<string>()
  const items: PlacedItem[] = []
  for (const i of parsed.data.items) {
    const view = views.get(i.viewId)
    if (!view) {
      errors.push(`unknown view "${i.viewId}" — use ids from list_views`)
      continue
    }
    const cards = viewCards(view)
    const card = i.cardId ? cards.find((c) => c.id === i.cardId) : cards[0]
    if (!card) {
      errors.push(`view "${i.viewId}" has no card "${i.cardId}" (cards: ${cards.map((c) => c.id).join(", ")})`)
      continue
    }
    const item = { ...i, cardId: card.id }
    const label = `card "${cardKey(item)}"`
    if (seen.has(cardKey(item))) errors.push(`${label} is on the dashboard twice`)
    if (i.x + i.w > 12) errors.push(`${label}: x + w exceeds 12 columns`)
    seen.add(cardKey(item))
    items.push(item)
  }
  return errors.length ? { errors } : store.dashboard.save({ items })
}

export interface ResolvedCard {
  view: ViewSpec
  card: CardDef
  /** Position on the dashboard; absent when the card is not pinned (e.g. listed on the view page). */
  item?: DashboardItem
  widgets: ResolvedWidget[]
}

/** Each pinned card's widgets, fetched like the full view's (same scope, mocks and capability rules). */
export async function resolveCards(items: DashboardItem[], catalog?: Catalog): Promise<(ResolvedCard & { item: DashboardItem })[]> {
  const cat = catalog ?? (await getCatalog())
  const views = await listViews()
  const cards = items.flatMap((item) => {
    const view = views.find((v) => v.id === item.viewId)
    const cards = view && viewCards(view)
    const card = cards && (item.cardId ? cards.find((c) => c.id === item.cardId) : cards[0])
    return view && card ? [{ view, card, item }] : []
  })
  return Promise.all(
    cards.map(async ({ view, card, item }) => ({
      view,
      card,
      item,
      widgets: await resolveWidgets({ id: view.id, widgets: card.widgets, scope: view.scope }, { catalog: cat }),
    })),
  )
}

/** All cards of one view (pinned or not) — for the view page. `sample` renders a template preview. */
export async function resolveViewCards(view: ViewSpec, opts: { catalog?: Catalog; sample?: boolean } = {}): Promise<ResolvedCard[]> {
  return Promise.all(
    viewCards(view).map(async (card) => ({
      view,
      card,
      widgets: await resolveWidgets({ id: view.id, widgets: card.widgets, scope: view.scope }, opts),
    })),
  )
}

export async function getDiscovery() {
  const [scans, catalog, state] = await Promise.all([readScans(), getCatalog(), store.state.get()])
  return { scans, catalog, dismissed: state.dismissed, discovery: buildDiscovery(scans, catalog, state.dismissed.integrations) }
}

/** Validate (schema + deterministic checks) and store a scan submitted by an agent. */
export async function submitScan(input: unknown): Promise<SubmitScanResponse> {
  const parsed = ScanResultSchema.safeParse(input)
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }
  const { errors, warnings } = checkScan(parsed.data, connectors.list().map((c) => c.manifest.id))
  if (errors.length) return { ok: false, errors }
  // scannedAt is always the Portal's clock — agents tend to guess it.
  const scan = await store.scans.save({ ...parsed.data, scannedAt: new Date().toISOString() })
  await store.progress.finish(scan.repo.id, scan.repo.name, `${scan.apps.length} apps · ${scan.integrations.length} integrations · ${scan.proposals.length} proposals`)
  const { discovery } = await getDiscovery()
  const summary = summarizeScan(asBuilt(scan), discovery)
  const url = `${portalUrl()}/repositories/add?repo=${encodeURIComponent(scan.repo.id)}`
  const next = [
    summary.available.length && `Enter credentials for ${summary.available.join(", ")} at ${url} (tool request_credentials) — never in the chat.`,
    summary.proposed.length &&
      (projectNamespace()
        ? `New connectors proposed: ${summary.proposed.join(", ")}. Build one in the user's BoDash project with the prompt build-connector (arg id: ${summary.proposed.map((id) => ownConnectorId(id)).join(" / ")}).`
        : `New connectors proposed: ${summary.proposed.join(", ")}. Build one with the prompt build-connector (arg id: <namespace>.<id> for the user's own, in their BoDash project; a plain id builds it into BoDash, from a bodash checkout).`),
    "Propose views with the prompt suggest-views.",
  ].filter((x): x is string => Boolean(x))
  return { ok: true, summary, warnings, onboardingUrl: url, next }
}

/** Validate and store a progress event reported by a scanning agent. */
export async function reportScanProgress(input: unknown) {
  const parsed = ScanProgressEventSchema.safeParse(input)
  if (!parsed.success) return { ok: false as const, errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }
  const errors = checkProgressEvent(parsed.data)
  if (errors.length) return { ok: false as const, errors }
  const progress = await store.progress.append(parsed.data)
  return { ok: true as const, status: progress.status, events: progress.events.length, url: `${portalUrl()}/repositories/add` }
}

export async function renderPrompt(name: string, args: Record<string, string> = {}) {
  const prompt = getPrompt(name)
  if (!prompt) return undefined
  const [{ scans, catalog, discovery, dismissed }, repositories] = await Promise.all([getDiscovery(), listRepositories()])
  return prompt.render({ catalog, scans, discovery, repositories, dismissedViews: dismissed.views, portalUrl: portalUrl(), args })
}

export interface BlockExample {
  blockId: string
  /** A template that uses the block (if any) — "see it in a view". */
  template?: { id: string; title: string }
  resolved: ResolvedWidget
}

/**
 * Each block's first example (props + sample rows from its manifest) as a
 * resolved widget for the catalog — no fetching, no repositories.
 */
export async function blockExamples(_catalog?: Catalog): Promise<BlockExample[]> {
  const templates = listTemplates()
  return blocks.list().map((b) => {
    const id = b.manifest.id
    const template = templates.find((t) => t.widgets.some((w) => w.block === id))
    const example = b.manifest.examples[0]!
    const shape = example.shape ?? "list"
    const widget: Widget = { id: `example-${id}`, block: id, props: example.props }
    return {
      blockId: id,
      template: template && { id: template.id, title: template.title },
      resolved: {
        widget,
        data: shape === "list" ? (example.rows as unknown as Entity[]) : [],
        shape,
        rows: example.rows,
        truncated: example.truncated,
        mode: "mock",
        ...(b.manifest.inputs && { inputs: exampleInputs(example) }),
      },
    }
  })
}

export const listPrompts = () => PROMPTS.map(({ name, description, args }) => ({ name, description, args: args ?? [] }))

/** Views pinned on the public demo. A new template stays off this list until someone adds it here. */
const DEMO_VIEWS = ["github-overview", "github-ci-health", "github-review-queue", "vercel-deployments"] as const

startDemoSeed(async () => {
  await store.scans.save({ ...DEMO_SCAN_RESULT, scannedAt: new Date().toISOString() })
  for (const id of DEMO_VIEWS) {
    const { view } = await instantiateTemplate(id)
    for (const card of viewCards(view).slice(1)) await pinCard(view.id, card.id)
  }
})
