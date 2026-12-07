import type { Deployment, Project } from "@bodash-app/sdk"

/** Live Supabase Management API client. Maps responses onto core entities. */

const API = "https://api.supabase.com"
const DASHBOARD = "https://supabase.com/dashboard/project"
/** Without a project in scope, migrations are read for at most this many projects of the account. */
export const MAX_PROJECTS = 10

export interface SupabaseCtx {
  token: string
  /** The Portal's per-connection HTTP (shared cache + ETag, rate limit, budget); global fetch outside the Portal. */
  http: (url: string | URL, init?: RequestInit) => Promise<Response>
}

async function api<T>(ctx: SupabaseCtx, path: string): Promise<T> {
  const url = new URL(path, API)
  const res = await ctx.http(url, { headers: { Authorization: `Bearer ${ctx.token}` } })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    throw new Error(`Supabase ${res.status} on ${url.pathname}: ${body?.message ?? res.statusText}`)
  }
  return res.json() as Promise<T>
}

export interface ApiProject {
  /** The project ref (also the subdomain of <ref>.supabase.co). */
  id: string
  ref?: string
  name: string
  organization_id?: string
  region?: string
  status?: string
  created_at: string
}

export interface ApiMigration {
  /** Timestamp prefix of the migration file, e.g. 20261118120000. */
  version: string
  name?: string | null
}

const refOf = (p: ApiProject) => p.ref ?? p.id

export function toProject(p: ApiProject): Project {
  const ref = refOf(p)
  return {
    kind: "project",
    id: ref,
    provider: "supabase",
    name: p.name,
    framework: "postgres",
    productionUrl: `https://${ref}.supabase.co`,
    updatedAt: new Date(p.created_at).toISOString(),
    url: `${DASHBOARD}/${ref}`,
    refs: [ref],
  }
}

/** `20261118120000` → ISO date (UTC); undefined when the version is not a timestamp. */
export function versionDate(version: string): string | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(version)
  if (!m) return undefined
  const [, y, mo, d, h, mi, s] = m.map(Number) as [number, number, number, number, number, number, number]
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi, s))
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

/** An applied migration as a deployment of the database schema. */
export function toMigration(project: ApiProject, m: ApiMigration): Deployment {
  const ref = refOf(project)
  return {
    kind: "deployment",
    id: `${ref}:${m.version}`,
    provider: "supabase",
    project: project.name,
    environment: "production",
    status: "ready",
    commitMessage: m.name || m.version,
    createdAt: versionDate(m.version) ?? new Date(project.created_at).toISOString(),
    url: `${DASHBOARD}/${ref}/database/migrations`,
    refs: [ref, m.version],
  }
}

export async function listProjects(ctx: SupabaseCtx): Promise<ApiProject[]> {
  return api<ApiProject[]>(ctx, "/v1/projects")
}

export async function fetchProjects(ctx: SupabaseCtx, project?: string): Promise<{ data: Project[]; truncated?: boolean }> {
  const projects = await listProjects(ctx)
  return { data: projects.filter((p) => matches(p, project)).map(toProject) }
}

/** A project param names a project by ref or by name. */
const matches = (p: ApiProject, project?: string) => !project || refOf(p) === project || p.name === project

/**
 * Applied migrations, newest first: of the project in scope, or — when the
 * repository has no project ref — of the account's projects (up to
 * MAX_PROJECTS; `truncated` past that). The API returns the whole history at once.
 */
export async function fetchMigrations(ctx: SupabaseCtx, project?: string): Promise<{ data: Deployment[]; truncated?: boolean }> {
  const projects = (await listProjects(ctx)).filter((p) => matches(p, project))
  const picked = projects.slice(0, MAX_PROJECTS)
  const lists = await Promise.all(
    picked.map(async (p) => (await api<ApiMigration[]>(ctx, `/v1/projects/${encodeURIComponent(refOf(p))}/database/migrations`)).map((m) => toMigration(p, m))),
  )
  const data = lists.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return { data, truncated: projects.length > picked.length }
}
