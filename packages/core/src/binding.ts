import type { Connector } from "./connector"
import type { RepoScope, Repository } from "./repository"

/**
 * Scope → resource params. A data source names the repositories it reads from
 * (`source.repos`, falling back to the view's `scope.repos`, then '*'); the
 * connector's `bind.repo` turns each repository into params (owner/name,
 * project…). Params a widget sets explicitly always win.
 */

/** Bound params for one repository: only keys the resource declares, never overriding explicit ones. */
export function bindParams(connector: Connector, resourceId: string, repo: Repository | undefined, explicit: Record<string, string> = {}): Record<string, string> {
  const resource = connector.manifest.resources.find((r) => r.id === resourceId)
  const allowed = new Set(resource?.params?.map((p) => p.key) ?? [])
  const bound: Record<string, string> = {}
  if (repo) for (const [k, v] of Object.entries(connector.bind?.repo?.(repo) ?? {})) if (v && allowed.has(k) && !(k in explicit)) bound[k] = v
  return bound
}

export interface ScopeTarget {
  repo: Repository
  /** Params from the repository (empty when the repo has no identifiers for this connector). */
  bound: Record<string, string>
}

/**
 * Repositories a data source fans out to. '*' keeps only repositories that
 * use the connector and can be bound; an explicit list keeps every listed
 * repository (unbindable ones come back with empty `bound`, so the UI can say why).
 */
export function scopeTargets(
  connector: Connector,
  resourceId: string,
  scope: RepoScope,
  repos: Repository[],
  explicit: Record<string, string> = {},
): ScopeTarget[] {
  const picked = scope === "*" ? repos.filter((r) => r.integrations.includes(connector.manifest.id)) : repos.filter((r) => scope.includes(r.id))
  const targets = picked.map((repo) => ({ repo, bound: bindParams(connector, resourceId, repo, explicit) }))
  return scope === "*" ? targets.filter((t) => Object.keys(t.bound).length) : targets
}

export function effectiveScope(sourceRepos: RepoScope | undefined, viewRepos: RepoScope | undefined): RepoScope {
  return sourceRepos ?? viewRepos ?? "*"
}

export function describeScope(scope: RepoScope, repos: Pick<Repository, "id" | "name">[]): string {
  if (scope === "*") return "all repositories"
  const names = scope.map((id) => repos.find((r) => r.id === id)?.name ?? id)
  return names.length <= 2 ? names.join(", ") : `${names.length} repositories`
}
