import { isQueryBudgetError, MAX_PAGES, type Commit, type Deployment, type PipelineRun, type PullRequest } from "@bodash-app/sdk"

/** Live GitLab REST API (v4) client — gitlab.com or self-managed. Read-only; maps responses onto core entities. */

export const DEFAULT_HOST = "https://gitlab.com"
const jiraKeys = (text: string) => [...new Set(text.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? [])]

export interface GitlabCtx {
  token: string
  /** Project path (`group/subgroup/project`) — GitLab takes it URL-encoded in place of the numeric id. */
  project: string
  /** `https://gitlab.com` (default) or a self-managed instance. */
  host?: string
  /** The Portal's per-connection HTTP (shared cache + ETag, rate limit, budget); global fetch outside the Portal. */
  http: (url: string | URL, init?: RequestInit) => Promise<Response>
  /** Follow pagination (up to MAX_PAGES) — the widget filters or aggregates the data. */
  all?: boolean
  /** The widget's window: date field + ISO bounds. Pushed into the API where it filters by that field. */
  range?: { field?: string; since?: string; until?: string }
  /** Page oldest-first where the API allows it. */
  order?: "asc" | "desc"
}

const base = (ctx: Pick<GitlabCtx, "host">) => ctx.host?.trim().replace(/\/+$/, "") || DEFAULT_HOST
const projectPath = (ctx: GitlabCtx, rest: string) => `/api/v4/projects/${encodeURIComponent(ctx.project)}${rest}`
/** Bounds of the range when it applies to `field` (the API can only filter by its own date field). */
const boundsFor = (ctx: GitlabCtx, field: string) => (ctx.range && (ctx.range.field ?? field) === field ? ctx.range : undefined)
/** Commit filters want `YYYY-MM-DDTHH:MM:SSZ`. */
const seconds = (iso?: string) => iso?.replace(/\.\d+Z$/, "Z")

/** The next page: `Link: <…>; rel="next"`, else `x-next-page` (GitLab.com may leave some pagination headers out). */
export function nextPage(res: Pick<Response, "headers">, url: URL): URL | undefined {
  const link = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get("link") ?? "")?.[1]
  if (link) return new URL(link, url)
  const n = res.headers.get("x-next-page")
  if (!n) return undefined
  const next = new URL(url)
  next.searchParams.set("page", n)
  return next
}

async function page<T>(ctx: GitlabCtx, target: string | URL, query: Record<string, string | undefined> = {}): Promise<{ body: T; next?: URL }> {
  const url = new URL(target, base(ctx))
  for (const [k, v] of Object.entries(query)) if (v) url.searchParams.set(k, v)
  const res = await ctx.http(url, { headers: { Accept: "application/json", "PRIVATE-TOKEN": ctx.token } })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: unknown; error?: unknown; error_description?: unknown } | null
    const detail = [body?.message, body?.error_description, body?.error].find((d) => typeof d === "string") as string | undefined
    // GitLab answers 404 for a project the token cannot see, so a missing project and a missing scope look alike.
    const hint = res.status === 404 ? " (also what GitLab answers for a project this token cannot read)" : ""
    throw new Error(`GitLab ${res.status} on ${decodeURIComponent(url.pathname)}: ${detail ?? (body?.message ? JSON.stringify(body.message).slice(0, 200) : res.statusText)}${hint}`)
  }
  return { body: (await res.json()) as T, next: nextPage(res, url) }
}

/** One page of a list (`per_page` 30), or with `ctx.all` the following ones (100 each) up to MAX_PAGES. `more`: items left behind (page cap or request budget). */
export async function list<T>(ctx: GitlabCtx, path: string, query: Record<string, string | undefined>): Promise<{ items: T[]; more: boolean }> {
  const first = await page<T[]>(ctx, path, { ...query, per_page: ctx.all ? "100" : "30" })
  const items = [...first.body]
  let next = first.next
  for (let n = 1; ctx.all && next && n < MAX_PAGES; n++) {
    try {
      const res = await page<T[]>(ctx, next)
      items.push(...res.body)
      next = res.next
    } catch (err) {
      if (isQueryBudgetError(err)) return { items, more: true }
      throw err
    }
  }
  return { items, more: !!next }
}

// ---- commits ---------------------------------------------------------------------

interface ApiCommit {
  id: string
  title: string
  message?: string
  author_name: string
  authored_date: string
  web_url: string
}

export async function fetchCommits(ctx: GitlabCtx, branch?: string): Promise<{ data: Commit[]; truncated: boolean }> {
  const b = boundsFor(ctx, "timestamp")
  const { items, more } = await list<ApiCommit>(ctx, projectPath(ctx, "/repository/commits"), { ref_name: branch, since: seconds(b?.since), until: seconds(b?.until) })
  return {
    truncated: more,
    data: items.map((c) => ({
      kind: "commit",
      id: c.id,
      provider: "gitlab",
      sha: c.id.slice(0, 7),
      message: c.title,
      author: c.author_name,
      repo: ctx.project,
      branch,
      timestamp: c.authored_date,
      url: c.web_url,
      refs: jiraKeys(c.message ?? c.title),
    })),
  }
}

// ---- merge requests ----------------------------------------------------------------

interface ApiMergeRequest {
  id: number
  iid: number
  title: string
  state: string
  draft?: boolean
  author?: { username: string } | null
  source_branch: string
  sha?: string | null
  created_at: string
  updated_at: string
  web_url: string
}

export async function fetchMergeRequests(ctx: GitlabCtx, state?: string): Promise<{ data: PullRequest[]; truncated: boolean }> {
  if (state && !["open", "draft", "merged", "closed"].includes(state)) throw new Error(`gitlab: unknown merge request state "${state}" (use open | draft | merged | closed)`)
  const byUpdated = ctx.range?.field === "updatedAt"
  const b = boundsFor(ctx, byUpdated ? "updatedAt" : "createdAt")
  const apiState = state === "open" || state === "draft" ? "opened" : state === "merged" ? "merged" : state === "closed" ? "closed" : "all"
  const key = byUpdated ? "updated" : "created"
  const { items, more } = await list<ApiMergeRequest>(ctx, projectPath(ctx, "/merge_requests"), {
    state: apiState,
    order_by: ctx.all ? `${key}_at` : "updated_at",
    sort: ctx.all && ctx.order === "asc" ? "asc" : "desc",
    [`${key}_after`]: b?.since,
    [`${key}_before`]: b?.until,
  })
  const prs = items.map((m): PullRequest => ({
    kind: "pull-request",
    id: String(m.id),
    provider: "gitlab",
    number: m.iid,
    title: m.title,
    author: m.author?.username ?? "unknown",
    state: m.state === "merged" ? "merged" : m.state === "opened" ? (m.draft ? "draft" : "open") : "closed",
    repo: ctx.project,
    branch: m.source_branch,
    headSha: m.sha ?? undefined,
    createdAt: m.created_at,
    updatedAt: m.updated_at,
    url: m.web_url,
    refs: [...(m.sha ? [m.sha.slice(0, 7)] : []), ...jiraKeys(`${m.title} ${m.source_branch}`)],
  }))
  return { truncated: more, data: state ? prs.filter((p) => p.state === state) : prs }
}

/** Pipeline status → the combined check status of a merge request's head commit. */
export function checksOf(status: string | undefined): PullRequest["checks"] {
  if (!status || status === "skipped") return undefined
  if (status === "success") return "passing"
  if (status === "failed" || status === "canceled" || status === "canceling") return "failing"
  return "pending"
}

/** Fills `checks` of open / draft merge requests: the newest pipeline on the head commit (one request each, for the rows a widget shows). */
export async function enrichMergeRequests(ctx: Omit<GitlabCtx, "project">, mrs: PullRequest[]): Promise<PullRequest[]> {
  return Promise.all(
    mrs.map(async (m) => {
      if ((m.state !== "open" && m.state !== "draft") || !m.headSha) return m
      const checks = await page<{ status?: string }[]>({ ...ctx, project: m.repo }, projectPath({ ...ctx, project: m.repo }, "/pipelines"), { sha: m.headSha, per_page: "1" })
        .then((r) => checksOf(r.body[0]?.status))
        .catch((err) => {
          if (isQueryBudgetError(err)) throw err
          return undefined
        })
      return { ...m, checks }
    }),
  )
}

// ---- pipelines -------------------------------------------------------------------------

interface ApiPipeline {
  id: number
  iid?: number
  name?: string | null
  status: string
  source?: string
  ref: string
  sha: string
  web_url: string
  created_at: string
  updated_at: string
}

const PIPELINE_STATUS: Record<string, PipelineRun["status"]> = {
  running: "in_progress",
  canceling: "in_progress",
  success: "success",
  failed: "failure",
  canceled: "cancelled",
  skipped: "cancelled",
}
const ACTIVE = new Set(["running", "canceling"])

export async function fetchPipelines(ctx: GitlabCtx, branch?: string): Promise<{ data: PipelineRun[]; truncated: boolean }> {
  const b = boundsFor(ctx, "startedAt")
  const { items, more } = await list<ApiPipeline>(ctx, projectPath(ctx, "/pipelines"), {
    ref: branch,
    order_by: "id",
    sort: ctx.all && ctx.order === "asc" ? "asc" : "desc",
    created_after: b?.since,
    created_before: b?.until,
  })
  return {
    truncated: more,
    data: items.map((p): PipelineRun => {
      const status = PIPELINE_STATUS[p.status] ?? "queued" // created, pending, preparing, waiting_*, scheduled, manual
      const finished = status !== "queued" && !ACTIVE.has(p.status)
      return {
        kind: "pipeline-run",
        id: String(p.id),
        provider: "gitlab",
        name: p.name || `Pipeline #${p.iid ?? p.id}`,
        status,
        branch: p.ref,
        commitSha: p.sha.slice(0, 7),
        event: p.source,
        startedAt: p.created_at,
        // The list has no `duration`: the time from creation to the last update (queueing included) stands in for it.
        durationSec: finished ? Math.max(0, Math.round((Date.parse(p.updated_at) - Date.parse(p.created_at)) / 1000)) : undefined,
        url: p.web_url,
        refs: [p.sha.slice(0, 7), ...jiraKeys(`${p.name ?? ""} ${p.ref}`)],
      }
    }),
  }
}

// ---- deployments --------------------------------------------------------------------------

interface ApiDeployment {
  id: number
  ref: string
  sha: string
  status: string
  created_at: string
  user?: { username: string } | null
  environment?: { id: number; name: string } | null
  deployable?: { started_at?: string | null; finished_at?: string | null; commit?: { title?: string } | null } | null
}

const DEPLOYMENT_STATUS: Record<string, Deployment["status"]> = {
  running: "building",
  success: "ready",
  failed: "error",
  canceled: "canceled",
  skipped: "canceled",
}

/** BoDash knows production / preview / development; GitLab environments are free-form, so only names that say "production" are production (review apps and anything unknown = preview). */
export function environmentOf(name: string): Deployment["environment"] {
  const n = name.toLowerCase()
  if (/^(prod|production|live)([-_/.].*)?$/.test(n) || /(^|[-_/.])(prod|production)$/.test(n)) return "production"
  if (/(^|[-_/.])(dev|development|test)([-_/.]|$)/.test(n)) return "development"
  return "preview"
}

export async function fetchDeployments(ctx: GitlabCtx, p: { environment?: string; status?: string }): Promise<{ data: Deployment[]; truncated: boolean }> {
  if (p.status && !["created", "running", "success", "failed", "canceled", "skipped", "blocked"].includes(p.status)) throw new Error(`gitlab: unknown deployment status "${p.status}"`)
  const b = boundsFor(ctx, "createdAt")
  // Only `updated_*` filters exist, and they require order_by=updated_at. A deployment is updated at or after it is created, so `since` is a safe lower bound; `until` is not.
  const { items, more } = await list<ApiDeployment>(ctx, projectPath(ctx, "/deployments"), { order_by: "updated_at", sort: "desc", environment: p.environment, status: p.status, updated_after: b?.since })
  const project = ctx.project.split("/").pop()!
  return {
    truncated: more,
    data: items.map((d): Deployment => {
      const started = d.deployable?.started_at ? Date.parse(d.deployable.started_at) : NaN
      const finished = d.deployable?.finished_at ? Date.parse(d.deployable.finished_at) : NaN
      const env = d.environment?.name ?? "unknown"
      return {
        kind: "deployment",
        id: String(d.id),
        provider: "gitlab",
        project,
        environment: environmentOf(env),
        status: DEPLOYMENT_STATUS[d.status] ?? "queued", // created, blocked
        branch: d.ref,
        commitSha: d.sha.slice(0, 7),
        commitMessage: d.deployable?.commit?.title ?? undefined,
        creator: d.user?.username,
        createdAt: d.created_at,
        durationSec: Number.isFinite(started) && Number.isFinite(finished) ? Math.max(0, Math.round((finished - started) / 1000)) : undefined,
        url: d.environment ? `${base(ctx)}/${ctx.project}/-/environments/${d.environment.id}` : `${base(ctx)}/${ctx.project}/-/environments`,
        refs: [d.sha.slice(0, 7), ...jiraKeys(d.deployable?.commit?.title ?? "")],
      }
    }),
  }
}
