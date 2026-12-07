import {
  authConfig,
  authenticateWithProviders,
  looksLikeToken,
  requiredScope,
  scopeAllows,
  SESSION_COOKIE,
  verifyLoginTicket,
  verifySession,
  type AuthConfig,
} from "@bodash/core/server"
import { createLoginLimiter, createTokenStore, LOGIN_MAX_FAILURES, LOGIN_WINDOW_MS, type LoginLimiter, type TokenStore } from "@bodash/store-postgres"
import { getDb } from "./db"

/**
 * Who may call the Portal (docs/DEPLOY.md). No `server-only`: the proxy
 * (`proxy.ts`, the one gate for pages and /api) and the route handlers both
 * use it. A page needs the admin's session cookie; an /api request the
 * cookie or a bearer token whose scopes cover it (`requiredScope`). Tokens
 * live in Postgres, so a revoked token stops working on every instance.
 */

const g = globalThis as { __bodashAuth?: { config: AuthConfig; tokens?: TokenStore; limiter: LoginLimiter; usedTickets: Map<string, number> } }

function state() {
  if (g.__bodashAuth) return g.__bodashAuth
  const db = getDb()
  return (g.__bodashAuth = { config: authConfig(), tokens: db && createTokenStore(db), limiter: db ? createLoginLimiter(db) : memoryLimiter(), usedTickets: new Map() })
}

export const getAuthConfig = () => state().config
export const getTokenStore = () => state().tokens
export const getLoginLimiter = () => state().limiter

/**
 * A sign-in link from `bodash init` / `bodash open` (`signLoginTicket`): valid for 10 minutes and once. "Once" is
 * remembered per process — with several replicas a ticket could be used once on each, still only inside its
 * 10 minutes; it is opened on the machine that runs the instance.
 */
export function consumeLoginTicket(ticket: string | null | undefined): boolean {
  const s = state()
  if (!s.config.enabled) return false
  const t = verifyLoginTicket(s.config.secret, ticket)
  const now = Date.now()
  for (const [jti, exp] of s.usedTickets) if (exp <= now) s.usedTickets.delete(jti)
  if (!t || s.usedTickets.has(t.jti)) return false
  s.usedTickets.set(t.jti, t.exp)
  return true
}

/** Without a database (single process) the limiter lives in memory. */
function memoryLimiter(): LoginLimiter {
  const m = new Map<string, { failures: number; since: number; until: number }>()
  return {
    async retryAfter(key) {
      return Math.max(0, Math.ceil(((m.get(key)?.until ?? 0) - Date.now()) / 1000))
    },
    async fail(key) {
      const now = Date.now()
      const e = m.get(key)
      const cur = !e || e.since < now - LOGIN_WINDOW_MS ? { failures: 0, since: now, until: 0 } : e
      cur.failures++
      if (cur.failures >= LOGIN_MAX_FAILURES) cur.until = now + LOGIN_WINDOW_MS
      m.set(key, cur)
    },
    async succeed(key) {
      m.delete(key)
    },
  }
}

export interface RequestInfo {
  method: string
  pathname: string
  cookie?: string
  authorization?: string | null
  /** All request headers, for registered auth providers (e.g. SSO). */
  headers?: Headers
}

export type Decision = { ok: true; via: "disabled" | "session" | "token" | "provider"; scopes: readonly string[]; who?: string } | { ok: false; status: 401 | 403; message: string }

export async function authorize(req: RequestInfo): Promise<Decision> {
  const { config, tokens } = state()
  if (!config.enabled) return { ok: true, via: "disabled", scopes: ["admin"] }
  if (verifySession(config.secret, req.cookie)) return { ok: true, via: "session", scopes: ["admin"] }
  const bearer = req.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (req.pathname.startsWith("/api/") && looksLikeToken(bearer)) {
    const token = await tokens?.verify(bearer)
    if (!token) return { ok: false, status: 401, message: "Invalid or revoked token" }
    const needed = requiredScope(req.method, req.pathname)
    if (!scopeAllows(token.scopes, needed)) return { ok: false, status: 403, message: `This token lacks the "${needed}" scope` }
    return { ok: true, via: "token", scopes: token.scopes }
  }
  // An extra way to sign in (e.g. SSO), if one is registered: it brings its own scopes.
  const who = req.headers ? await authenticateWithProviders({ method: req.method, pathname: req.pathname, headers: req.headers }) : null
  if (who) {
    const needed = req.pathname.startsWith("/api/") ? requiredScope(req.method, req.pathname) : "admin"
    return scopeAllows(who.scopes, needed) ? { ok: true, via: "provider", scopes: who.scopes, who: who.name } : { ok: false, status: 403, message: `"${who.name}" lacks the "${needed}" scope` }
  }
  return { ok: false, status: 401, message: "Sign in required" }
}

/** For route handlers: the cookie + Authorization header of a Request. */
export const requestInfo = (req: Request): RequestInfo => ({
  method: req.method,
  pathname: new URL(req.url).pathname,
  cookie: req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`))?.[1],
  authorization: req.headers.get("authorization"),
  headers: req.headers,
})

/** Rate-limit key of a client: the first hop of X-Forwarded-For (set it at your reverse proxy) or one shared bucket. */
export const clientKey = (headers: Headers) => headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "local"
