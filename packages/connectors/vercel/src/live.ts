import { isQueryBudgetError, MAX_PAGES, type Deployment, type FetchResult, type Project } from "@bodash-app/sdk"

/** Live Vercel REST API client. Maps responses onto core entities. */

const API = "https://api.vercel.com"
const jiraKeys = (text: string) => [...new Set(text.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? [])]

/** List responses carry `pagination.next` (a timestamp) while more items exist. */
interface Pagination {
  next?: number | null
}

export interface VercelCtx {
  token: string
  teamId?: string
  /** The Portal's per-connection HTTP (shared cache + ETag, rate limit, budget); global fetch outside the Portal. */
  http: (url: string | URL, init?: RequestInit) => Promise<Response>
  /** Follow pagination (up to MAX_PAGES) — the widget filters or aggregates the data. */
  all?: boolean
  /** The widget's window: date field + ISO bounds (pushed into the API for deployments' createdAt). */
  range?: { field?: string; since?: string; until?: string }
}

async function api<T>(ctx: VercelCtx, path: string, query: Record<string, string | undefined> = {}): Promise<T> {
  const url = new URL(path, API)
  for (const [k, v] of Object.entries({ ...query, teamId: ctx.teamId })) if (v) url.searchParams.set(k, v)
  const res = await ctx.http(url, { headers: { Authorization: `Bearer ${ctx.token}` } })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
    throw new Error(`Vercel ${res.status} on ${url.pathname}: ${body?.error?.message ?? res.statusText}`)
  }
  return res.json() as Promise<T>
}

/** Dashboard URLs need the team/user slug; resolve it once per token+team. */
const slugCache = new Map<string, Promise<string | undefined>>()
function scopeSlug(ctx: VercelCtx): Promise<string | undefined> {
  const key = `${ctx.token}:${ctx.teamId ?? ""}`
  let slug = slugCache.get(key)
  if (!slug) {
    slug = (
      ctx.teamId
        ? api<{ slug: string }>(ctx, `/v2/teams/${ctx.teamId}`).then((t) => t.slug)
        : api<{ user: { username: string } }>({ token: ctx.token, http: ctx.http }, "/v2/user").then((u) => u.user.username)
    ).catch(() => {
      slugCache.delete(key)
      return undefined
    })
    slugCache.set(key, slug)
  }
  return slug
}

interface ApiProject {
  id: string
  name: string
  framework?: string | null
  updatedAt?: number
  createdAt: number
  link?: { type?: string; org?: string; repo?: string; projectNamespace?: string; projectName?: string }
  targets?: { production?: { alias?: string[] } }
  alias?: { domain: string }[]
}

export async function fetchProjects(ctx: VercelCtx): Promise<FetchResult & { data: Project[] }> {
  const [{ projects, pagination }, slug] = await Promise.all([api<{ projects: ApiProject[]; pagination?: Pagination }>(ctx, "/v9/projects", { limit: "100" }), scopeSlug(ctx)])
  return { truncated: pagination?.next != null, data: projects.map((p) => {
    const org = p.link?.org ?? p.link?.projectNamespace
    const name = p.link?.repo ?? p.link?.projectName
    const repo = org && name ? `${org}/${name}` : undefined
    const domain = p.targets?.production?.alias?.[0] ?? p.alias?.[0]?.domain
    return {
      kind: "project",
      id: p.id,
      provider: "vercel",
      name: p.name,
      framework: p.framework ?? undefined,
      repo,
      productionUrl: domain ? `https://${domain}` : undefined,
      updatedAt: new Date(p.updatedAt ?? p.createdAt).toISOString(),
      url: slug ? `https://vercel.com/${slug}/${p.name}` : undefined,
      refs: repo ? [repo] : [],
    }
  }) }
}

export interface ApiDeployment {
  uid: string
  name: string
  url?: string
  inspectorUrl?: string | null
  created: number
  buildingAt?: number
  ready?: number
  state?: string
  readyState?: string
  target?: string | null
  creator?: { username?: string }
  meta?: Record<string, string | undefined>
}

const STATE: Record<string, Deployment["status"]> = {
  QUEUED: "queued",
  INITIALIZING: "building",
  BUILDING: "building",
  READY: "ready",
  ERROR: "error",
  CANCELED: "canceled",
}

/**
 * Deployments newest-first: one page of 50, or with `ctx.all` pages of 100
 * (`until` = the previous page's `pagination.next`) up to MAX_PAGES, inside
 * the range when it is on `createdAt` (`since` / `until`, ms).
 */
export async function listDeployments(ctx: VercelCtx, query: Record<string, string | undefined>): Promise<{ items: ApiDeployment[]; more: boolean }> {
  const b = ctx.range && (ctx.range.field ?? "createdAt") === "createdAt" ? ctx.range : undefined
  const ms = (iso?: string) => (iso ? String(Date.parse(iso)) : undefined)
  const base = { ...query, limit: ctx.all ? "100" : "50", since: ms(b?.since) }
  type Page = { deployments: ApiDeployment[]; pagination?: Pagination }
  const first = await api<Page>(ctx, "/v6/deployments", { ...base, until: ms(b?.until) })
  const items = [...first.deployments]
  let next = first.pagination?.next
  for (let page = 1; ctx.all && next != null && page < MAX_PAGES; page++) {
    try {
      const res = await api<Page>(ctx, "/v6/deployments", { ...base, until: String(next) })
      items.push(...res.deployments)
      next = res.pagination?.next
    } catch (err) {
      if (isQueryBudgetError(err)) return { items, more: true }
      throw err
    }
  }
  return { items, more: next != null }
}

export async function fetchDeployments(ctx: VercelCtx, project?: string, environment?: string): Promise<FetchResult & { data: Deployment[] }> {
  const target = environment === "production" || environment === "preview" ? environment : undefined
  const { items: deployments, more } = await listDeployments(ctx, { projectId: project, target })
  return { truncated: more, data: deployments.map((d) => {
    const meta = d.meta ?? {}
    const sha = meta.githubCommitSha ?? meta.gitlabCommitSha ?? meta.bitbucketCommitSha
    const message = meta.githubCommitMessage ?? meta.gitlabCommitMessage ?? meta.bitbucketCommitMessage
    const branch = meta.githubCommitRef ?? meta.gitlabCommitRef ?? meta.bitbucketCommitRef
    const shortSha = sha?.slice(0, 7)
    return {
      kind: "deployment",
      id: d.uid,
      provider: "vercel",
      project: d.name,
      environment: d.target === "production" ? "production" : "preview",
      status: STATE[d.readyState ?? d.state ?? ""] ?? "queued",
      branch,
      commitSha: shortSha,
      commitMessage: message?.split("\n")[0],
      creator: meta.githubCommitAuthorLogin ?? d.creator?.username,
      createdAt: new Date(d.created).toISOString(),
      durationSec: d.ready && d.buildingAt ? Math.max(0, Math.round((d.ready - d.buildingAt) / 1000)) : undefined,
      url: d.inspectorUrl ?? (d.url ? `https://${d.url}` : undefined),
      refs: [...(shortSha ? [shortSha] : []), ...jiraKeys(`${message ?? ""} ${branch ?? ""}`)],
    }
  }) }
}
