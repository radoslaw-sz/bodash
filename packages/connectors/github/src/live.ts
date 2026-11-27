import type { Commit, PipelineRun, PullRequest } from "@devportal/core"

/** Live GitHub REST API client. Maps responses onto core entities. */

const API = "https://api.github.com"
const jiraKeys = (text: string) => [...new Set(text.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? [])]

export interface GithubCtx {
  token: string
  repo: string
}

async function gh<T>(ctx: GithubCtx, path: string, query: Record<string, string | undefined> = {}): Promise<T> {
  const url = new URL(path, API)
  for (const [k, v] of Object.entries(query)) if (v) url.searchParams.set(k, v)
  const res = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${ctx.token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    throw new Error(`GitHub ${res.status} on ${url.pathname}: ${body?.message ?? res.statusText}`)
  }
  return res.json() as Promise<T>
}

interface ApiCommit {
  sha: string
  html_url: string
  author: { login: string } | null
  commit: { message: string; author: { name: string; date: string } | null }
}

export async function fetchCommits(ctx: GithubCtx, branch?: string): Promise<Commit[]> {
  const data = await gh<ApiCommit[]>(ctx, `/repos/${ctx.repo}/commits`, { sha: branch, per_page: "30" })
  return data.map((c) => ({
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
  }))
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

export async function fetchPullRequests(ctx: GithubCtx, state?: string): Promise<PullRequest[]> {
  const apiState = state === "open" || state === "draft" ? "open" : state === "merged" || state === "closed" ? "closed" : "all"
  const data = await gh<ApiPull[]>(ctx, `/repos/${ctx.repo}/pulls`, { state: apiState, sort: "updated", direction: "desc", per_page: "30" })
  const prs = await Promise.all(
    data.map(async (p): Promise<PullRequest> => {
      const prState: PullRequest["state"] = p.merged_at ? "merged" : p.state === "closed" ? "closed" : p.draft ? "draft" : "open"
      // Check status costs one request per PR — only worth it for PRs still in flight.
      const checks = p.state === "open" ? await checksFor(ctx, p.head.sha).catch(() => undefined) : undefined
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
        checks,
        createdAt: p.created_at,
        updatedAt: p.updated_at,
        url: p.html_url,
        refs: [p.head.sha.slice(0, 7), ...jiraKeys(`${p.title} ${p.head.ref}`)],
      }
    }),
  )
  return state ? prs.filter((p) => p.state === state) : prs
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

export async function fetchWorkflowRuns(ctx: GithubCtx, branch?: string): Promise<PipelineRun[]> {
  const { workflow_runs } = await gh<ApiRuns>(ctx, `/repos/${ctx.repo}/actions/runs`, { branch, per_page: "30" })
  return workflow_runs.map((r) => {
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
  })
}
