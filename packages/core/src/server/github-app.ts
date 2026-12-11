import { createHash, createHmac, createPrivateKey, randomBytes, sign, timingSafeEqual } from "node:crypto"

/**
 * "Sign in with GitHub" (docs/USERS.md): a GitHub App, created from BoDash with the manifest flow and installed in the
 * organisation. The app's installation reads who belongs to it, so no person's token is ever kept. Pure protocol: the
 * caller brings `fetch` (the Portal passes its SSRF-guarded one).
 */

export const GITHUB_COM = "https://github.com"

/** How long a membership counts without GitHub confirming it again (an outage never takes access away sooner). */
export const MEMBERSHIP_MAX_AGE_MS = 30 * 24 * 3600 * 1000

/** The origin of a GitHub host as typed: `github.com`, or a GitHub Enterprise Server address. http only on loopback (tests). */
export function normalizeGitHubHost(input: string): string {
  const raw = input.trim() || GITHUB_COM
  let u: URL
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    throw new Error(`Not a GitHub address: ${input}`)
  }
  const loopback = u.hostname === "localhost" || u.hostname === "127.0.0.1"
  if (u.protocol !== "https:" && !(u.protocol === "http:" && loopback)) throw new Error("The GitHub address must use https.")
  if (u.username || u.password) throw new Error("The GitHub address must not carry credentials.")
  return u.hostname === "www.github.com" ? GITHUB_COM : u.origin
}

/** What an identity is stored under. Another host is another provider: its user ids never match github.com's. */
export const githubProviderId = (host: string) => (host === GITHUB_COM ? "github" : `github:${new URL(host).host}`)

const apiBase = (host: string) => (host === GITHUB_COM ? "https://api.github.com" : `${host}/api/v3`)

const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
export const isGitHubLogin = (s: string) => LOGIN.test(s)

// ---- the manifest flow -----------------------------------------------------------------

/** The app GitHub creates for us: read members and email addresses, no webhook, private to its organisation. */
export function githubAppManifest(o: { bodashUrl: string; org: string }) {
  const url = o.bodashUrl.replace(/\/$/, "")
  return {
    name: `BoDash ${o.org}`.slice(0, 34),
    url,
    description: "Sign in to BoDash with your GitHub account.",
    redirect_url: `${url}/settings/sign-in/github/created`,
    callback_urls: [`${url}/auth/github/callback`],
    setup_url: `${url}/settings/sign-in/github/installed`,
    public: false,
    // The manifest calls "Email addresses" `emails`; GitHub refuses the whole manifest for `email_addresses`, the REST API's name.
    default_permissions: { members: "read", emails: "read" },
    default_events: [],
  }
}

/** Where the browser POSTs the manifest (a form with the field `manifest`). */
export const manifestPostUrl = (host: string, org: string, state: string) => `${host}/organizations/${encodeURIComponent(org)}/settings/apps/new?state=${encodeURIComponent(state)}`

export const installUrl = (host: string, slug: string) => (host === GITHUB_COM ? `${host}/apps/${slug}/installations/new` : `${host}/github-apps/${slug}/installations/new`)

// ---- signed short-lived values (the OAuth state cookie) --------------------------------

/** `purpose` separates this from sessions and every other value signed with the same secret. */
export function signBlob(secret: string, purpose: string, data: object, ttlMs: number): string {
  const body = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + ttlMs })).toString("base64url")
  return `${body}.${createHmac("sha256", secret).update(`${purpose}:${body}`).digest("base64url")}`
}

export function readBlob<T>(secret: string, purpose: string, value: string | null | undefined): T | null {
  const [body, mac] = value?.split(".") ?? []
  if (!body || !mac) return null
  const want = createHmac("sha256", secret).update(`${purpose}:${body}`).digest("base64url")
  if (mac.length !== want.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T & { exp: number }
    return data.exp > Date.now() ? data : null
  } catch {
    return null
  }
}

export const randomState = () => randomBytes(24).toString("base64url")
export const pkceChallenge = (verifier: string) => createHash("sha256").update(verifier).digest("base64url")

export function authorizeUrl(o: { host: string; clientId: string; redirectUri: string; state: string; verifier?: string }): string {
  const u = new URL(`${o.host}/login/oauth/authorize`)
  u.searchParams.set("client_id", o.clientId)
  u.searchParams.set("redirect_uri", o.redirectUri)
  u.searchParams.set("state", o.state)
  u.searchParams.set("allow_signup", "false")
  if (o.verifier) {
    u.searchParams.set("code_challenge", pkceChallenge(o.verifier))
    u.searchParams.set("code_challenge_method", "S256")
  }
  return u.toString()
}

/** The app's own token (RS256), good for ten minutes. */
export function appJwt(appId: string, privateKey: string, now = Date.now()): string {
  const enc = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url")
  const s = Math.floor(now / 1000)
  const data = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({ iss: appId, iat: s - 60, exp: s + 9 * 60 })}`
  return `${data}.${sign("RSA-SHA256", Buffer.from(data), createPrivateKey(privateKey)).toString("base64url")}`
}

// ---- the API ---------------------------------------------------------------------------

/** GitHub answered with an error, or did not answer (`status` 0). */
export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = "GitHubError"
  }
}

export interface GitHubUser {
  id: number
  login: string
  name: string | null
}
export interface GitHubAppCreated {
  id: number
  slug: string
  name: string
  client_id: string
  client_secret: string
  pem: string
  html_url: string
  owner?: { login?: string }
}
export interface GitHubPerson {
  id: number
  login: string
}

const MAX_PAGES = 50 // 5000 members or teams

export function githubApi(host: string, fetchFn: typeof fetch) {
  const api = apiBase(host)

  async function call(url: string, init: { method?: string; token?: string; body?: string; headers?: Record<string, string> } = {}): Promise<Response> {
    try {
      return await fetchFn(url, {
        method: init.method ?? "GET",
        headers: {
          accept: "application/vnd.github+json",
          "user-agent": "BoDash",
          "x-github-api-version": "2022-11-28",
          ...(init.token && { authorization: `Bearer ${init.token}` }),
          ...init.headers,
        },
        ...(init.body !== undefined && { body: init.body }),
        cache: "no-store",
      })
    } catch (e) {
      throw new GitHubError(`GitHub could not be reached: ${(e as Error).message}`, 0)
    }
  }

  async function json<T>(res: Response, what: string): Promise<T> {
    if (!res.ok) throw new GitHubError(`GitHub: ${what} failed (HTTP ${res.status})`, res.status)
    return (await res.json().catch(() => {
      throw new GitHubError(`GitHub: ${what} returned no JSON`, res.status)
    })) as T
  }

  async function pages<T>(path: string, token: string, what: string): Promise<T[]> {
    const out: T[] = []
    for (let page = 1; page <= MAX_PAGES; page++) {
      const rows = await json<T[]>(await call(`${api}${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`, { token }), what)
      out.push(...rows)
      if (rows.length < 100) return out
    }
    // Rather no answer than a partial one: a member missing from a cut-off list must not look like someone who left.
    throw new GitHubError(`GitHub: ${what} has more than ${MAX_PAGES * 100} entries`, 0)
  }

  const state = async (path: string, token: string, what: string): Promise<{ state?: string; user?: { id?: number } } | null> => {
    const res = await call(`${api}${path}`, { token })
    if (res.status === 404) return null
    return json(res, what)
  }

  return {
    convertManifest: async (code: string) => json<GitHubAppCreated>(await call(`${api}/app-manifests/${encodeURIComponent(code)}/conversions`, { method: "POST" }), "creating the app"),

    async exchangeCode(o: { clientId: string; clientSecret: string; code: string; redirectUri: string; verifier?: string }): Promise<string> {
      const body = new URLSearchParams({ client_id: o.clientId, client_secret: o.clientSecret, code: o.code, redirect_uri: o.redirectUri, ...(o.verifier && { code_verifier: o.verifier }) })
      const res = await call(`${host}/login/oauth/access_token`, { method: "POST", body: body.toString(), headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" } })
      const data = await json<{ access_token?: string; error?: string }>(res, "signing in")
      if (!data.access_token) throw new GitHubError(`GitHub refused the sign-in (${data.error ?? "no token"})`, 401)
      return data.access_token
    },
    user: async (token: string) => json<GitHubUser>(await call(`${api}/user`, { token }), "reading your profile"),
    emails: async (token: string) => json<{ email: string; primary: boolean; verified: boolean }[]>(await call(`${api}/user/emails`, { token }), "reading your email addresses"),

    userByLogin: async (token: string, login: string) => json<GitHubUser>(await call(`${api}/users/${encodeURIComponent(login)}`, { token }), `finding @${login}`),

    installation: async (jwt: string, id: number) => json<{ id: number; account: { login: string; type?: string } }>(await call(`${api}/app/installations/${id}`, { token: jwt }), "reading the installation"),
    orgInstallation: async (jwt: string, org: string) => json<{ id: number; account: { login: string } }>(await call(`${api}/orgs/${encodeURIComponent(org)}/installation`, { token: jwt }), `finding the installation in ${org}`),
    installationToken: async (jwt: string, id: number) => json<{ token: string; expires_at: string }>(await call(`${api}/app/installations/${id}/access_tokens`, { method: "POST", token: jwt }), "reading the organisation"),

    /** Active membership of that very account (a login can be given to someone else); false = clearly not a member. */
    async isOrgMember(token: string, org: string, person: GitHubPerson): Promise<boolean> {
      const m = await state(`/orgs/${encodeURIComponent(org)}/memberships/${encodeURIComponent(person.login)}`, token, "checking membership")
      return m?.state === "active" && m.user?.id === person.id
    },
    async isTeamMember(token: string, org: string, team: string, login: string): Promise<boolean> {
      const m = await state(`/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(team)}/memberships/${encodeURIComponent(login)}`, token, "checking a team")
      return m?.state === "active"
    },
    orgMembers: (token: string, org: string) => pages<GitHubPerson>(`/orgs/${encodeURIComponent(org)}/members`, token, `listing members of ${org}`),
    teams: (token: string, org: string) => pages<{ slug: string; name: string }>(`/orgs/${encodeURIComponent(org)}/teams`, token, `listing teams of ${org}`),
    teamMembers: (token: string, org: string, team: string) => pages<GitHubPerson>(`/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(team)}/members`, token, `listing the team ${team}`),
  }
}

export type GitHubApi = ReturnType<typeof githubApi>
