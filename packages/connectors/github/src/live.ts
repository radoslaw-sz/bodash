import { isQueryBudgetError, type Commit, type FetchResult, type PipelineRun, type PullRequest } from "@bodash/core"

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
}

async function gh<T>(ctx: GithubCtx, path: string, query: Record<string, string | undefined> = {}): Promise<T> {
  return (await ghPage<T>(ctx, path, query)).body
}

/** One page of a list endpoint; `more` = GitHub announces a next page (Link: rel="next"). */
async function ghPage<T>(ctx: GithubCtx, path: string, query: Record<string, string | undefined> = {}): Promise<{ body: T; more: boolean }> {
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
  return { body: (await res.json()) as T, more: /rel="next"/.test(res.headers.get("link") ?? "") }
}

interface ApiCommit {
  sha: string
  html_url: string
  author: { login: string } | null
  commit: { message: string; author: { name: string; date: string } | null }
}

export async function fetchCommits(ctx: GithubCtx, branch?: string): Promise<FetchResult & { data: Commit[] }> {
  const { body: data, more } = await ghPage<ApiCommit[]>(ctx, `/repos/${ctx.repo}/commits`, { sha: branch, per_page: "30" })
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

export async function fetchPullRequests(ctx: GithubCtx, state?: string): Promise<FetchResult & { data: PullRequest[] }> {
  const apiState = state === "open" || state === "draft" ? "open" : state === "merged" || state === "closed" ? "closed" : "all"
  const { body: data, more } = await ghPage<ApiPull[]>(ctx, `/repos/${ctx.repo}/pulls`, { state: apiState, sort: "updated", direction: "desc", per_page: "30" })
  const prs = await Promise.all(
    data.map(async (p): Promise<PullRequest> => {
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
        url: p.html_url,
        refs: [p.head.sha.slice(0, 7), ...jiraKeys(`${p.title} ${p.head.ref}`)],
      }
    }),
  )
  const shown = state ? prs.filter((p) => p.state === state) : prs
  // Check status costs one request per PR (N+1) — only for PRs still in flight that the widget actually shows.
  const sha = new Map(data.map((p) => [String(p.number), p.head.sha]))
  const detailed = shown.filter((p) => p.state === "open" || p.state === "draft").slice(0, ctx.limit ?? 10)
  await Promise.all(
    detailed.map(async (p) => {
      p.checks = await checksFor(ctx, sha.get(p.id)!).catch((err) => {
        if (isQueryBudgetError(err)) throw err
        return undefined
      })
    }),
  )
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
  const { body: { workflow_runs }, more } = await ghPage<ApiRuns>(ctx, path, { branch, per_page: "30" })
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
