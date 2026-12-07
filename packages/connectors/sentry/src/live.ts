import { isQueryBudgetError, MAX_PAGES, type ErrorEntity, type FetchResult, type Project } from "@bodash-app/sdk"

/** Live Sentry REST API client (docs.sentry.io/api). Read-only; maps responses onto core entities. */

export const DEFAULT_HOST = "https://sentry.io"

export interface SentryCtx {
  token: string
  /** Organization slug: every endpoint used here is organization-scoped. */
  organization: string
  /** Sentry's web / API origin: `https://sentry.io` (default), a region such as `https://de.sentry.io`, or a self-hosted instance. */
  host?: string
  /** The Portal's per-connection HTTP (shared cache + ETag, rate limit, budget); global fetch outside the Portal. */
  http: (url: string | URL, init?: RequestInit) => Promise<Response>
  /** Follow pagination (up to MAX_PAGES) — the widget filters or aggregates the data. */
  all?: boolean
  /** The widget's window: date field + ISO bounds (pushed into the search for `lastSeen` / `firstSeen`). */
  range?: { field?: string; since?: string; until?: string }
  /** The clock, for the relative bounds of the search (tests). */
  now?: number
}

const base = (ctx: Pick<SentryCtx, "host">) => ctx.host?.trim().replace(/\/+$/, "") || DEFAULT_HOST
const orgPath = (ctx: SentryCtx, rest: string) => `/organizations/${encodeURIComponent(ctx.organization)}${rest}`

/** The cursor of the next page: `Link: <…>; rel="next"; results="true"; cursor="0:100:0"` — a next link with `results="false"` is the end. */
export function nextCursor(link: string | null): string | undefined {
  for (const entry of (link ?? "").split(/,\s*(?=<)/)) {
    if (entry.includes('rel="next"') && entry.includes('results="true"')) return /cursor="([^"]+)"/.exec(entry)?.[1]
  }
  return undefined
}

async function api<T>(ctx: SentryCtx, path: string, query: Record<string, string | undefined> = {}): Promise<{ data: T; next?: string }> {
  const url = new URL(`/api/0${path}`, base(ctx))
  // An empty value is meaningful (`query=` = every status), so only undefined is skipped.
  for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, v)
  const res = await ctx.http(url, { headers: { Authorization: `Bearer ${ctx.token}` } })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { detail?: unknown } | null
    throw new Error(`Sentry ${res.status} on ${url.pathname}: ${typeof body?.detail === "string" ? body.detail : res.statusText}`)
  }
  return { data: (await res.json()) as T, next: nextCursor(res.headers.get("link")) }
}

/**
 * One page, or with `ctx.all` the following ones (the `rel="next"` cursor) up to MAX_PAGES. `more`: the API has
 * further pages, or the widget's request budget ran out — a `QueryBudgetError` ends paging with what was read.
 */
async function pages<T>(ctx: SentryCtx, path: string, query: Record<string, string | undefined>): Promise<{ items: T[]; more: boolean }> {
  const first = await api<T[]>(ctx, path, query)
  const items = [...first.data]
  let next = first.next
  for (let page = 1; ctx.all && next && page < MAX_PAGES; page++) {
    try {
      const res = await api<T[]>(ctx, path, { ...query, cursor: next })
      items.push(...res.data)
      next = res.next
    } catch (err) {
      if (isQueryBudgetError(err)) return { items, more: true }
      throw err
    }
  }
  return { items, more: next !== undefined }
}

// ---- issues → `error` -----------------------------------------------------------------

export interface ApiIssue {
  id: string
  shortId?: string
  title: string
  culprit?: string | null
  permalink?: string
  level?: string
  status?: string
  /** A string in the API ("150"). */
  count?: string | number
  userCount?: number
  firstSeen: string
  lastSeen: string
  project?: { slug?: string; name?: string }
  assignedTo?: { name?: string; email?: string } | null
}

/** What a widget can ask for. `status` is a state (unresolved by default), `query` extra Sentry search terms. */
export interface IssueQuery {
  project?: string
  environment?: string
  status?: string
  query?: string
}

const STATUS_TERM: Record<string, string> = { unresolved: "is:unresolved", resolved: "is:resolved", ignored: "is:archived", archived: "is:archived", all: "" }

/**
 * Sentry search terms for the widget's window. `lastSeen:-72h` (seen within 72 hours) and `lastSeen:+24h`
 * (seen 24 hours ago or earlier) are the documented relative syntax; the lower bound rounds outwards, so
 * the search never drops a row the window keeps — BoDash filters exactly afterwards.
 */
export function windowTerms(range: SentryCtx["range"], now: number): string[] {
  const field = range?.field ?? "lastSeen"
  if (!range || (field !== "lastSeen" && field !== "firstSeen")) return []
  const terms: string[] = []
  const since = Math.ceil((now - Date.parse(range.since ?? "")) / 3_600_000)
  if (since > 0) terms.push(`${field}:-${since}h`)
  const until = Math.floor((now - Date.parse(range.until ?? "")) / 3_600_000)
  if (until > 0) terms.push(`${field}:+${until}h`)
  return terms
}

export function issueSearch(q: IssueQuery, ctx: Pick<SentryCtx, "range" | "now">): string {
  const state = q.status ?? "unresolved"
  if (!(state in STATUS_TERM)) throw new Error(`Sentry: unknown status "${state}" (unresolved | resolved | ignored | all)`)
  return [STATUS_TERM[state], ...windowTerms(ctx.range, ctx.now ?? Date.now()), q.query?.trim()].filter(Boolean).join(" ")
}

/**
 * Issues of the organization, one page of 50 or with `ctx.all` pages of 100 (the `rel="next"` cursor) up to MAX_PAGES.
 * Newest first by last seen — by first seen when the widget's window is on `firstSeen`. The API has no ascending
 * order, so `ctx.order` is not honoured.
 */
export async function listIssues(ctx: SentryCtx, q: IssueQuery): Promise<{ items: ApiIssue[]; more: boolean }> {
  const query = {
    query: issueSearch(q, ctx),
    sort: ctx.range?.field === "firstSeen" ? "new" : "date",
    limit: ctx.all ? "100" : "50",
    project: q.project,
    environment: q.environment,
  }
  return pages<ApiIssue>(ctx, orgPath(ctx, "/issues/"), query)
}

const LEVEL: Record<string, ErrorEntity["level"]> = { fatal: "fatal", error: "error", warning: "warning", info: "info" }

/** Sentry calls an archived issue `ignored` in the API; anything not resolved or archived (new, ongoing, regressed, escalating…) is unresolved. */
const statusOf = (s?: string): ErrorEntity["status"] => (s === "resolved" ? "resolved" : s === "ignored" || s === "archived" || s === "muted" ? "ignored" : "unresolved")

export function mapIssue(i: ApiIssue, environment?: string): ErrorEntity {
  return {
    kind: "error",
    id: i.id,
    provider: "sentry",
    title: i.title,
    culprit: i.culprit || undefined,
    project: i.project?.slug ?? i.project?.name ?? "",
    environment,
    level: LEVEL[i.level ?? ""] ?? "info",
    status: statusOf(i.status),
    events: Number(i.count) || 0,
    users: i.userCount,
    assignee: i.assignedTo?.name ?? i.assignedTo?.email ?? undefined,
    firstSeen: i.firstSeen,
    lastSeen: i.lastSeen,
    url: i.permalink,
    // The short id ("WEB-1A2") is what commit messages carry to resolve an issue — the join with commits.
    refs: i.shortId ? [i.shortId] : [],
  }
}

export async function fetchIssues(ctx: SentryCtx, q: IssueQuery): Promise<FetchResult & { data: ErrorEntity[] }> {
  const { items, more } = await listIssues(ctx, q)
  return { truncated: more, data: items.map((i) => mapIssue(i, q.environment)) }
}

// ---- projects → `project` --------------------------------------------------------------

interface ApiProject {
  id: string
  slug: string
  name: string
  platform?: string | null
  dateCreated?: string
}

export async function fetchProjects(ctx: SentryCtx): Promise<FetchResult & { data: Project[] }> {
  const { items, more } = await pages<ApiProject>(ctx, orgPath(ctx, "/projects/"), { per_page: "100" })
  return {
    truncated: more,
    // The API has no "updated" date for a project: the creation date stands in (like Supabase).
    data: items.map((p) => ({
      kind: "project" as const,
      id: p.id,
      provider: "sentry",
      name: p.slug,
      framework: p.platform ?? undefined,
      updatedAt: p.dateCreated ?? new Date(0).toISOString(),
      url: `${base(ctx)}/organizations/${encodeURIComponent(ctx.organization)}/projects/${encodeURIComponent(p.slug)}/`,
      refs: [],
    })),
  }
}

/** Environment names of the organization (the values of the `sentry:environment` dimension). */
export async function fetchEnvironments(ctx: SentryCtx): Promise<string[]> {
  const { data } = await api<{ name: string }[]>(ctx, orgPath(ctx, "/environments/"))
  return data.map((e) => e.name).sort((a, b) => a.localeCompare(b))
}
