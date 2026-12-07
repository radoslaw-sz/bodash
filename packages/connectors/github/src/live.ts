import { isQueryBudgetError, MAX_PAGES, type Commit, type FetchResult, type PipelineRun, type PullRequest } from "@bodash-app/sdk"

/** Live GitHub REST API client. Maps responses onto core entities. */

const API = "https://api.github.com"
const jiraKeys = (text: string) => [...new Set(text.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? [])]

export interface GithubCtx {
  token: string
  repo: string
  /** The Portal's per-connection HTTP (shared cache + ETag, rate limit, budget); global fetch outside the Portal. */
  http: (url: string | URL, init?: RequestInit) => Promise<Response>
  /** Items the widget shows — per-item detail requests stop there. */
  limit?: number
  /** Follow pagination (up to MAX_PAGES) — the widget filters or aggregates the data. */
  all?: boolean
  /** The widget's window: date field + ISO bounds. Pushed into the API where it filters by that field. */
  range?: { field?: string; since?: string; until?: string }
  /** Page oldest-first where the API allows it (pull requests). */
  order?: "asc" | "desc"
}

/** Bounds of the range when it applies to `field` (the API can only filter by its own date field). */
const boundsFor = (ctx: GithubCtx, field: string) => (ctx.range && (ctx.range.field ?? field) === field ? ctx.range : undefined)

async function gh<T>(ctx: GithubCtx, path: string, query: Record<string, string | undefined> = {}): Promise<T> {
  return (await ghPage<T>(ctx, path, query)).body
}

/** One page of a list endpoint; `next` = the URL GitHub announces for the next page (Link: rel="next"). */
async function ghPage<T>(ctx: GithubCtx, path: string | URL, query: Record<string, string | undefined> = {}): Promise<{ body: T; next?: URL }> {
  const url = new URL(path, API)
  for (const [k, v] of Object.entries(query)) if (v) url.searchParams.set(k, v)
  const res = await ctx.http(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${ctx.token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    throw new Error(`GitHub ${res.status} on ${url.pathname}: ${body?.message ?? res.statusText}`)
  }
  const next = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get("link") ?? "")?.[1]
  return { body: (await res.json()) as T, next: next ? new URL(next) : undefined }
}

/**
 * Items of a list endpoint: one page (`per_page` 30), or with `ctx.all` every
 * page (100 each, up to MAX_PAGES) until `done(item)` holds for an item —
 * results must be sorted so that `done` marks the end of the range.
 * `more` = items left behind (page cap or request budget hit).
 */
export async function ghList<T, I>(
  ctx: GithubCtx,
  path: string,
  query: Record<string, string | undefined>,
  items: (body: T) => I[],
  done?: (item: I) => boolean,
): Promise<{ items: I[]; more: boolean }> {
  const first = await ghPage<T>(ctx, path, { ...query, per_page: ctx.all ? "100" : "30" })
  const out = items(first.body)
  let next = first.next
  for (let page = 1; ctx.all && next && page < MAX_PAGES; page++) {
    if (done && out.some(done)) return { items: out, more: false }
    try {
      const res = await ghPage<T>(ctx, next)
      out.push(...items(res.body))
      next = res.next
    } catch (err) {
      // Out of budget mid-way: keep what we have and say it is partial.
      if (isQueryBudgetError(err)) return { items: out, more: true }
      throw err
    }
  }
  return { items: out, more: !!next && !(done && out.some(done)) }
}

interface ApiCommit {
  sha: string
  html_url: string
  author: { login: string } | null
  commit: { message: string; author: { name: string; date: string } | null }
}

export async function fetchCommits(ctx: GithubCtx, branch?: string): Promise<FetchResult & { data: Commit[] }> {
  const b = boundsFor(ctx, "timestamp")
  const { items: data, more } = await ghList<ApiCommit[], ApiCommit>(ctx, `/repos/${ctx.repo}/commits`, { sha: branch, since: b?.since, until: b?.until }, (x) => x)
  return { truncated: more, data: data.map((c) => ({
    kind: "commit",
    id: c.sha,
    provider: "github",
    sha: c.sha.slice(0, 7),
    message: c.commit.message.split("\n")[0]!,
    author: c.author?.login ?? c.commit.author?.name ?? "unknown",
    repo: ctx.repo,
    branch,
    timestamp: c.commit.author?.date ?? new Date(0).toISOString(),
    url: c.html_url,
    refs: jiraKeys(c.commit.message),
  })) }
}

interface ApiPull {
  number: number
  title: string
  html_url: string
  state: "open" | "closed"
  draft?: boolean
  merged_at: string | null
  user: { login: string } | null
  head: { ref: string; sha: string }
  created_at: string
  updated_at: string
  requested_reviewers?: unknown[]
  requested_teams?: unknown[]
}

interface ApiCheckRuns {
  total_count: number
  check_runs: { status: string; conclusion: string | null }[]
}

const FAILING = new Set(["failure", "timed_out", "cancelled", "action_required", "startup_failure"])

async function checksFor(ctx: GithubCtx, sha: string): Promise<PullRequest["checks"]> {
  const { total_count, check_runs } = await gh<ApiCheckRuns>(ctx, `/repos/${ctx.repo}/commits/${sha}/check-runs`, { per_page: "100" })
  if (!total_count) return undefined
  if (check_runs.some((r) => r.conclusion && FAILING.has(r.conclusion))) return "failing"
  if (check_runs.some((r) => r.status !== "completed")) return "pending"
  return "passing"
}

/** Fills `checks` of open / draft PRs (one request each) — the Portal calls it for the rows a widget shows. */
export async function enrichPullRequests(ctx: Omit<GithubCtx, "repo">, prs: PullRequest[]): Promise<PullRequest[]> {
  return Promise.all(
    prs.map(async (p) => {
      if ((p.state !== "open" && p.state !== "draft") || !p.headSha) return p
      const checks = await checksFor({ ...ctx, repo: p.repo }, p.headSha).catch((err) => {
        if (isQueryBudgetError(err)) throw err
        return undefined
      })
      return { ...p, checks }
    }),
  )
}

export async function fetchPullRequests(ctx: GithubCtx, state?: string): Promise<FetchResult & { data: PullRequest[] }> {
  const apiState = state === "open" || state === "draft" ? "open" : state === "merged" || state === "closed" ? "closed" : "all"
  // One page = most recently updated. Paging everything follows the range's field (created / updated) in the planned
  // order, so it stops at the window's edge: newest-first past `since`, oldest-first past `until`.
  const byUpdated = ctx.range?.field === "updatedAt"
  const b = boundsFor(ctx, byUpdated ? "updatedAt" : "createdAt")
  const at = (p: ApiPull) => Date.parse(byUpdated ? p.updated_at : p.created_at)
  const asc = ctx.order === "asc"
  const edge = asc ? (b?.until ? Date.parse(b.until) : undefined) : b?.since ? Date.parse(b.since) : undefined
  const { items: data, more } = await ghList<ApiPull[], ApiPull>(
    ctx,
    `/repos/${ctx.repo}/pulls`,
    { state: apiState, sort: ctx.all ? (byUpdated ? "updated" : "created") : "updated", direction: ctx.all && asc ? "asc" : "desc" },
    (x) => x,
    ctx.all && edge !== undefined ? (p) => (asc ? at(p) > edge : at(p) < edge) : undefined,
  )
  const prs = data.map((p): PullRequest => {
    const prState: PullRequest["state"] = p.merged_at ? "merged" : p.state === "closed" ? "closed" : p.draft ? "draft" : "open"
    return {
      kind: "pull-request",
      id: String(p.number),
      provider: "github",
      number: p.number,
      title: p.title,
      author: p.user?.login ?? "unknown",
      state: prState,
      repo: ctx.repo,
      branch: p.head.ref,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      headSha: p.head.sha,
      requestedReviewers: (p.requested_reviewers?.length ?? 0) + (p.requested_teams?.length ?? 0),
      url: p.html_url,
      refs: [p.head.sha.slice(0, 7), ...jiraKeys(`${p.title} ${p.head.ref}`)],
    }
  })
  const shown = state ? prs.filter((p) => p.state === state) : prs
  return { truncated: more, data: shown }
}

interface ApiRuns {
  workflow_runs: {
    id: number
    name: string | null
    display_title?: string
    html_url: string
    status: string | null
    conclusion: string | null
    head_branch: string | null
    head_sha: string
    event: string
    run_started_at?: string
    created_at: string
    updated_at: string
  }[]
}

function runStatus(status: string | null, conclusion: string | null): PipelineRun["status"] {
  if (status === "in_progress") return "in_progress"
  if (status !== "completed") return "queued"
  if (conclusion === "success" || conclusion === "neutral") return "success"
  if (conclusion === "cancelled" || conclusion === "skipped" || conclusion === "stale") return "cancelled"
  return "failure"
}

/** Active workflows of a repository, by file name (the id GitHub accepts in /actions/workflows/{file}/runs). */
export async function fetchWorkflows(ctx: GithubCtx): Promise<{ file: string; name: string }[]> {
  const { workflows } = await gh<{ workflows: { name: string; path: string; state: string }[] }>(ctx, `/repos/${ctx.repo}/actions/workflows`, { per_page: "100" })
  return workflows.filter((w) => w.state === "active" && w.path.startsWith(".github/workflows/")).map((w) => ({ file: w.path.split("/").pop()!, name: w.name }))
}

export async function fetchWorkflowRuns(ctx: GithubCtx, branch?: string, workflow?: string): Promise<FetchResult & { data: PipelineRun[] }> {
  const path = workflow ? `/repos/${ctx.repo}/actions/workflows/${encodeURIComponent(workflow)}/runs` : `/repos/${ctx.repo}/actions/runs`
  const day = (iso?: string) => iso?.slice(0, 10)
  const b = boundsFor(ctx, "startedAt")
  const created = b?.since || b?.until ? `${day(b.since) ?? "*"}..${day(b.until) ?? "*"}` : undefined
  const { items: workflow_runs, more } = await ghList<ApiRuns, ApiRuns["workflow_runs"][number]>(ctx, path, { branch, created }, (b) => b.workflow_runs)
  return { truncated: more, data: workflow_runs.map((r) => {
    const status = runStatus(r.status, r.conclusion)
    const startedAt = r.run_started_at ?? r.created_at
    const done = r.status === "completed"
    return {
      kind: "pipeline-run",
      id: String(r.id),
      provider: "github",
      name: r.name ?? "workflow",
      status,
      branch: r.head_branch ?? "",
      commitSha: r.head_sha.slice(0, 7),
      event: r.event,
      startedAt,
      durationSec: done ? Math.max(0, Math.round((Date.parse(r.updated_at) - Date.parse(startedAt)) / 1000)) : undefined,
      url: r.html_url,
      refs: [r.head_sha.slice(0, 7), ...jiraKeys(`${r.display_title ?? ""} ${r.head_branch ?? ""}`)],
    }
  }) }
}
