import "server-only"

import {
  bindParams,
  buildCatalog,
  connectorCapabilities,
  effectiveScope,
  readCapability,
  repositoryFromScan,
  scopeTargets,
  STALE_AFTER_DAYS,
  type RepoScope,
  type Repository,
  buildDiscovery,
  checkProgressEvent,
  checkScan,
  ScanProgressEventSchema,
  ScanResultSchema,
  summarizeScan,
  type SubmitScanResponse,
  getPrompt,
  PROMPTS,
  ViewSpecSchema,
  requiredConnectors,
  type Catalog,
  type CatalogConnector,
  type Entity,
  type ViewSpecInput,
  type ViewSpec,
  type Widget,
} from "@devportal/core"
import * as store from "@devportal/core/server"
import { blocks, connectors } from "./plugins"

/**
 * Gateway = the Portal's server-side API. Used by pages (directly) and by
 * HTTP routes (which the MCP server calls). No AI here.
 */

export const portalUrl = () => process.env.DEVPORTAL_URL ?? "http://localhost:3000"

export async function getCatalog() {
  const configured = await store.configuredConnectorIds()
  return buildCatalog(
    connectors.list(),
    blocks.list().map((b) => b.manifest),
    (id) => (configured.has(id) ? "connected" : "not-connected"),
  )
}

// ---- repositories -------------------------------------------------------------

/** Repositories found by discovery, newest scan first. */
export async function listRepositories(): Promise<Repository[]> {
  return (await store.listScans()).map(repositoryFromScan)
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
  if (repo.headSha && (await store.getCredentials("github"))) {
    try {
      const { data } = await fetchResource("github", "commits", { branch: repo.defaultBranch ?? "" }, repo)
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
  return store.listViews()
}

export async function getView(id: string) {
  return store.getView(id)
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

/** Add a template to the dashboard with a repository scope ('*' when omitted). Same template + same scope → the existing view. */
export async function instantiateTemplate(templateId: string, repos?: RepoScope): Promise<ViewSpec> {
  const template = findTemplate(templateId)
  if (!template) throw new Error(`Unknown template "${templateId}"`)
  const views = await listViews()
  const key = JSON.stringify(repos ?? "*")
  const existing = templateInstances(templateId, views).find((v) => JSON.stringify(v.scope?.repos ?? "*") === key)
  if (existing) return existing
  const result = await validateView({ ...template, scope: repos && repos !== "*" ? { repos } : undefined })
  if ("errors" in result) throw new Error(result.errors.join("\n"))
  const taken = new Set(views.map((v) => v.id))
  let id = template.id
  for (let n = 2; taken.has(id); n++) id = `${template.id}-${n}`
  return store.saveView({ ...result.view, id, templateId, createdBy: "template" })
}

/** Change a saved view's default repositories (`undefined` = all). Widgets with their own source.repos keep them. */
export async function setViewScope(viewId: string, repos: RepoScope | undefined) {
  const view = await store.getView(viewId)
  if (!view) return { errors: [`unknown view "${viewId}"`] }
  const result = await validateView({ ...view, scope: repos && repos !== "*" ? { ...view.scope, repos } : undefined })
  if ("errors" in result) return result
  return { view: await store.saveView(result.view) }
}

/** Repositories a view reads from, across all widgets ('*' entries resolve to the repos that use the widget's connector). */
export function viewRepositories(view: Pick<ViewSpec, "widgets" | "scope">, repos: Repository[]): Repository[] {
  const ids = new Set<string>()
  for (const w of view.widgets) {
    if (!w.source) continue
    const scope = effectiveScope(w.source.repos, view.scope?.repos)
    for (const r of repos) if (scope === "*" ? r.integrations.includes(w.source.connector) : scope.includes(r.id)) ids.add(r.id)
  }
  return repos.filter((r) => ids.has(r.id))
}

/** Validates a view against the catalog (unknown blocks/connectors/resources/capabilities) and the scanned repositories. */
export async function validateView(input: unknown): Promise<{ view: ViewSpec } | { errors: string[] }> {
  const parsed = ViewSpecSchema.safeParse(input)
  if (!parsed.success) return { errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }
  const errors: string[] = []
  const known = new Set(connectors.list().flatMap((c) => connectorCapabilities(c.manifest)))
  const repoIds = new Set((await listRepositories()).map((r) => r.id))
  const checkScope = (where: string, scope: RepoScope | undefined) => {
    if (!scope || scope === "*") return
    for (const id of scope) if (!repoIds.has(id)) errors.push(`${where}: unknown repository "${id}" — use ids from list_repositories or "*"`)
  }
  checkScope("scope.repos", parsed.data.scope?.repos)
  for (const w of parsed.data.widgets) {
    const block = blocks.get(w.block)
    if (!block) errors.push(`widget ${w.id}: unknown block "${w.block}"`)
    else {
      const props = block.manifest.props.safeParse(w.props ?? {})
      if (!props.success) errors.push(`widget ${w.id}: invalid props — ${props.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`)
    }
    if (w.source) {
      const c = connectors.get(w.source.connector)
      const r = c?.manifest.resources.find((r) => r.id === w.source!.resource)
      if (!c) errors.push(`widget ${w.id}: unknown connector "${w.source.connector}"`)
      else if (!r) errors.push(`widget ${w.id}: connector "${c.manifest.id}" has no resource "${w.source.resource}"`)
      else if (block && block.manifest.accepts !== "any" && !block.manifest.accepts.includes(r.entity))
        errors.push(`widget ${w.id}: block "${w.block}" does not accept "${r.entity}"`)
      checkScope(`widget ${w.id}: source.repos`, w.source.repos)
    }
    for (const cap of w.requires ?? [])
      if (!known.has(cap)) errors.push(`widget ${w.id}: no connector provides capability "${cap}" (known: ${[...known].join(", ")})`)
  }
  return errors.length ? { errors } : { view: parsed.data }
}

/** One fetch, optionally bound to one repository. */
/** `sample: true` serves the connector's sample data even when it is connected (template previews). */
export async function fetchResource(connectorId: string, resource: string, params: Record<string, string> = {}, repo?: Repository, opts: { sample?: boolean } = {}) {
  const connector = connectors.require(connectorId)
  const credentials = opts.sample ? undefined : await store.getCredentials(connectorId)
  // Live once the user has saved credentials; until then connectors serve mock data.
  const mode: "mock" | "live" = credentials ? "live" : "mock"
  const bound = bindParams(connector, resource, repo, params)
  const data = await connector.fetch(resource, { ...bound, ...params }, { credentials, mode })
  return { data, mode, connected: !!credentials, bound }
}

const TIME_FIELDS = ["timestamp", "createdAt", "startedAt", "updatedAt"] as const
const timeOf = (e: Entity) => {
  const rec = e as unknown as Record<string, unknown>
  for (const f of TIME_FIELDS) if (typeof rec[f] === "string") return rec[f] as string
  return ""
}

export interface ScopedFetch {
  data: Entity[]
  mode: "mock" | "live"
  /** Repositories the data came from (empty = not repository-bound). */
  repos: Repository[]
  /** Per-repository failures / repos that cannot be bound; the rest of the data is still shown. */
  warnings: string[]
}

/**
 * Fetch a data source across its repository scope and merge the results
 * (newest first). Sample data is not repository-specific, so mock mode
 * fetches once.
 */
export async function fetchScoped(
  source: { connector: string; resource: string; params?: Record<string, string> },
  scope: RepoScope,
  repos: Repository[],
  opts: { sample?: boolean } = {},
): Promise<ScopedFetch> {
  const connector = connectors.require(source.connector)
  const params = source.params ?? {}
  const live = !opts.sample && !!(await store.getCredentials(source.connector))
  const targets = live ? scopeTargets(connector, source.resource, scope, repos, params) : []
  const unbindable = targets.filter((t) => !Object.keys(t.bound).length)
  const bindable = targets.filter((t) => Object.keys(t.bound).length)
  const warnings = unbindable.map((t) => `${t.repo.name}: no ${connector.manifest.name} identifiers from the scan`)
  if (!bindable.length) {
    const { data, mode } = await fetchResource(source.connector, source.resource, params, undefined, opts)
    return { data, mode, repos: [], warnings }
  }
  const results = await Promise.allSettled(bindable.map((t) => fetchResource(source.connector, source.resource, params, t.repo)))
  const data: Entity[] = []
  const ok: Repository[] = []
  results.forEach((r, i) => {
    if (r.status === "fulfilled") {
      data.push(...r.value.data)
      ok.push(bindable[i]!.repo)
    } else warnings.push(`${bindable[i]!.repo.name}: ${(r.reason as Error).message}`)
  })
  if (!ok.length) throw new Error(warnings.join("\n"))
  if (ok.length > 1) data.sort((a, b) => timeOf(b).localeCompare(timeOf(a)))
  return { data, mode: "live", repos: ok, warnings }
}

export interface ResolvedWidget {
  widget: Widget
  data: Entity[]
  error?: string
  mode?: "mock" | "live"
  scope?: RepoScope
  /** Repositories the data came from. */
  repos?: Repository[]
  warnings?: string[]
  /** Capabilities the widget requires that nothing connected provides — the widget is hidden. */
  missing?: string[]
}

/** `sample: true` renders every widget with sample data (previews of templates not on the dashboard). */
export async function resolveWidgets(view: Pick<ViewSpec, "widgets" | "scope">, opts: { scope?: RepoScope; catalog?: Catalog; sample?: boolean } = {}): Promise<ResolvedWidget[]> {
  const [granted, repos] = await Promise.all([(opts.catalog ? Promise.resolve(opts.catalog) : getCatalog()).then(grantedCapabilities), listRepositories()])
  const viewRepos = opts.scope ?? view.scope?.repos
  return Promise.all(
    view.widgets.map(async (widget): Promise<ResolvedWidget> => {
      const missing = (widget.requires ?? []).filter((c) => !granted.has(c))
      if (missing.length) return { widget, data: [], missing }
      if (!widget.source) return { widget, data: [] }
      const scope = effectiveScope(widget.source.repos, viewRepos)
      try {
        return { widget, scope, ...(await fetchScoped(widget.source, scope, repos, { sample: opts.sample })) }
      } catch (err) {
        return { widget, scope, data: [], error: (err as Error).message }
      }
    }),
  )
}

export async function getDiscovery() {
  const [scans, catalog, state] = await Promise.all([store.listScans(), getCatalog(), store.getState()])
  return { scans, catalog, dismissed: state.dismissed, discovery: buildDiscovery(scans, catalog, state.dismissed.integrations) }
}

/** Validate (schema + deterministic checks) and store a scan submitted by an agent. */
export async function submitScan(input: unknown): Promise<SubmitScanResponse> {
  const parsed = ScanResultSchema.safeParse(input)
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }
  const { errors, warnings } = checkScan(parsed.data, connectors.list().map((c) => c.manifest.id))
  if (errors.length) return { ok: false, errors }
  // scannedAt is always the Portal's clock — agents tend to guess it.
  const scan = await store.saveScan({ ...parsed.data, scannedAt: new Date().toISOString() })
  await store.finishProgress(scan.repo.id, scan.repo.name, `${scan.apps.length} apps · ${scan.integrations.length} integrations · ${scan.proposals.length} proposals`)
  const { discovery } = await getDiscovery()
  const summary = summarizeScan(scan, discovery)
  const url = `${portalUrl()}/repositories/add?repo=${encodeURIComponent(scan.repo.id)}`
  const next = [
    summary.available.length && `Enter credentials for ${summary.available.join(", ")} at ${url} (tool request_credentials) — never in the chat.`,
    summary.proposed.length && `New connectors proposed: ${summary.proposed.join(", ")}. Build one from the devportal repo with the prompt build-connector (arg id).`,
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
  const progress = await store.appendProgress(parsed.data)
  return { ok: true as const, status: progress.status, events: progress.events.length, url: `${portalUrl()}/repositories/add` }
}

export async function renderPrompt(name: string, args: Record<string, string> = {}) {
  const prompt = getPrompt(name)
  if (!prompt) return undefined
  const [{ scans, catalog, discovery, dismissed }, repositories] = await Promise.all([getDiscovery(), listRepositories()])
  return prompt.render({ catalog, scans, discovery, repositories, dismissedViews: dismissed.views, portalUrl: portalUrl(), args })
}

export const listPrompts = () => PROMPTS.map(({ name, description, args }) => ({ name, description, args: args ?? [] }))

export { store }
