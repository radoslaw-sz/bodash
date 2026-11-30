import type { BindValue, Connector, DimensionValue, Query } from "./connector"
import { repoBinding, type RepoScope, type Repository } from "./repository"
import { connectorOfDimension, dimensionOf, normalizeScope, SHARED_DIMENSIONS, type Scope } from "./scope"

/**
 * Scope → queries. A data source's scope (see scope.ts) picks repositories
 * (and, later, other dimension values); the connector's `bind` turns them into
 * queries — which connection runs each one and the params it adds (owner/name,
 * project…). Params a widget sets explicitly always win.
 */

/** A repository as one connector sees it. */
export function repoValue(repo: Repository, connectorId: string): BindValue {
  const { connection, ids } = repoBinding(repo, connectorId)
  return { dimension: "repo", id: repo.id, name: repo.name, connection, ids }
}

/** Keys the resource declares. */
const declaredParams = (connector: Connector, resourceId: string) => new Set(connector.manifest.resources.find((r) => r.id === resourceId)?.params?.map((p) => p.key) ?? [])

/** Only keys the resource declares, never overriding explicit ones. */
function restrictParams(allowed: Set<string>, params: Record<string, string>, explicit: Record<string, string>) {
  return Object.fromEntries(Object.entries(params).filter(([k, v]) => v && allowed.has(k) && !(k in explicit)))
}

export interface ScopeTarget {
  /** Params restricted to the resource; empty when the repositories have no identifiers for this connector. */
  query: Query
  /** Repositories the query covers. */
  repos: Repository[]
  /** The connector bound the repositories, but the resource takes none of those params (e.g. Vercel projects) — the repo dimension does not apply. */
  ignored: boolean
}

/**
 * Queries a data source fans out to. `repo` '*' keeps only repositories that
 * use the connector and can be bound; an explicit list keeps every listed
 * repository (unbindable ones come back with empty params, so the UI can say
 * why). A `connection` dimension narrows to those connections.
 */
export function scopeTargets(
  connector: Connector,
  resourceId: string,
  scope: Scope,
  repos: Repository[],
  explicit: Record<string, string> = {},
): ScopeTarget[] {
  const id = connector.manifest.id
  const repoScope = dimensionOf(scope, "repo")
  const picked = repoScope === "*" ? repos.filter((r) => r.integrations.includes(id)) : repos.filter((r) => repoScope.includes(r.id))
  const values = picked.map((r) => repoValue(r, id))
  const queries: Query[] = connector.bind?.repo
    ? connector.bind.repo(values, { resource: resourceId })
    : values.map((v) => ({ connection: v.connection, params: {}, tags: { repo: [v.id] } }))
  const connections = dimensionOf(scope, "connection")
  const allowed = declaredParams(connector, resourceId)
  const targets = queries
    .filter((q) => connections === "*" || connections.includes(q.connection))
    .map((q) => ({
      query: { ...q, params: restrictParams(allowed, q.params, explicit) },
      repos: picked.filter((r) => q.tags.repo?.includes(r.id)),
      ignored: Object.keys(q.params).length > 0 && !Object.keys(q.params).some((k) => allowed.has(k)),
    }))
  return repoScope === "*" ? targets.filter((t) => Object.keys(t.query.params).length) : targets
}

/**
 * Can this source filter by a native dimension? It must be the connector's own
 * (declared + bound) and the resource must take a param the binding produces
 * (a widget's explicit param for it wins → not applied).
 */
export function dimensionApplies(connector: Connector, resourceId: string, key: string, explicit: Record<string, string> = {}): boolean {
  const name = key.slice(key.indexOf(":") + 1)
  const bind = connector.bind?.[name]
  if (connectorOfDimension(key) !== connector.manifest.id || !bind || !connector.manifest.dimensions?.some((d) => d.name === name)) return false
  const probe = bind([{ dimension: key, id: "_", name: "_", connection: "", ids: {} }], { resource: resourceId })
  const allowed = declaredParams(connector, resourceId)
  return probe.some((q) => Object.keys(restrictParams(allowed, q.params, explicit)).length > 0)
}

/**
 * Native dimensions (`<connector>:<name>`) applied to a widget's queries: every
 * query × every picked value, keeping valid tuples only — same connection (when
 * the value has one), no conflicting params, and the value exists for the
 * query's repositories (`DimensionValue.scope`, from `valuesOf`).
 * `ignored` lists dimensions set in the scope that this source cannot filter by:
 * another provider's, or one the resource takes no param for.
 */
export function expandNative(
  connector: Connector,
  resourceId: string,
  targets: ScopeTarget[],
  scope: Scope,
  explicit: Record<string, string> = {},
  valuesOf: (key: string) => DimensionValue[] | undefined = () => undefined,
): { targets: ScopeTarget[]; ignored: string[] } {
  const allowed = declaredParams(connector, resourceId)
  const ignored: string[] = []
  for (const [key, value] of Object.entries(normalizeScope(scope) ?? {})) {
    if ((SHARED_DIMENSIONS as readonly string[]).includes(key)) continue
    if (!dimensionApplies(connector, resourceId, key, explicit)) {
      ignored.push(key)
      continue
    }
    const bind = connector.bind![key.slice(key.indexOf(":") + 1)]!
    const known = valuesOf(key)
    // With the dimension's values at hand, ids that exist nowhere are dropped (the caller reports them as stale) — no queries that can only 404.
    const values: BindValue[] = (value as string[]).filter((v) => !known || known.some((k) => k.id === v)).map((v) => ({ dimension: key, id: v, name: known?.find((k) => k.id === v)?.name ?? v, connection: "", ids: {} }))
    if (!values.length) {
      // Every picked value is gone: nothing matches (not "unfiltered").
      targets = []
      continue
    }
    const queries = bind(values, { resource: resourceId }).map((q) => ({ ...q, params: restrictParams(allowed, q.params, explicit) }))
    targets = targets.flatMap((t) =>
      queries
        .filter((d) => !d.connection || d.connection === t.query.connection)
        .filter((d) => Object.entries(d.params).every(([k, v]) => !(k in t.query.params) || t.query.params[k] === v))
        .filter((d) =>
          (d.tags[key] ?? []).every((vid) => {
            const where = known?.find((k) => k.id === vid)?.scope
            return !where || Object.entries(where).every(([dim, ids]) => (t.query.tags[dim] ?? []).some((x) => ids.includes(x)))
          }),
        )
        .map((d) => ({ ...t, query: { connection: t.query.connection, params: { ...t.query.params, ...d.params }, tags: { ...t.query.tags, ...d.tags } } })),
    )
  }
  return { targets, ignored }
}

/** What a connector binds a repository to, unrestricted — for showing it in the UI. */
export function repoParams(connector: Connector, repo: Repository): Record<string, string> {
  return connector.bind?.repo?.([repoValue(repo, connector.manifest.id)], { resource: "" })[0]?.params ?? {}
}

export function describeScope(scope: RepoScope, repos: Pick<Repository, "id" | "name">[]): string {
  if (scope === "*") return "all repositories"
  const names = scope.map((id) => repos.find((r) => r.id === id)?.name ?? id)
  return names.length <= 2 ? names.join(", ") : `${names.length} repositories`
}
