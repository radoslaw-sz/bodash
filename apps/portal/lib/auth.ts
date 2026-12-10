import {
  authConfig,
  authenticateWithProviders,
  BREAK_GLASS_ID,
  breakGlassMode,
  breakGlassVersion,
  effectiveScopes,
  looksLikeToken,
  MEMBERSHIP_MAX_AGE_MS,
  readSession,
  requiredScope,
  ROLE_RANK,
  ROLE_SCOPES,
  scopeAllows,
  SESSION_COOKIE,
  verifyLoginTicket,
  type AuthConfig,
  type BreakGlassMode,
  type Role,
} from "@bodash/core/server"
import { createLoginLimiter, createTokenStore, createUserStore, LOGIN_MAX_FAILURES, LOGIN_WINDOW_MS, type LoginLimiter, type Member, type TokenStore, type UserStore } from "@bodash/store-postgres"
import { getDb } from "./db"

/**
 * Who may call the Portal (docs/DEPLOY.md). No `server-only`: the proxy
 * (`proxy.ts`, the one gate for pages and /api) and the route handlers both
 * use it. A page needs the admin's session cookie; an /api request the
 * cookie or a bearer token whose scopes cover it (`requiredScope`). Tokens
 * live in Postgres, so a revoked token stops working on every instance.
 */

interface AuthState {
  config: AuthConfig
  breakGlass: BreakGlassMode
  tokens?: TokenStore
  users?: UserStore
  limiter: LoginLimiter
  usedTickets: Map<string, number>
  members: Map<string, { member: Member | null; at: number }>
}
const g = globalThis as { __bodashAuth?: AuthState }

function state(): AuthState {
  if (g.__bodashAuth) return g.__bodashAuth
  const db = getDb()
  return (g.__bodashAuth = {
    config: authConfig(),
    breakGlass: breakGlassMode(),
    tokens: db && createTokenStore(db),
    users: db && createUserStore(db),
    limiter: db ? createLoginLimiter(db) : memoryLimiter(),
    usedTickets: new Map(),
    members: new Map(),
  })
}

export const getAuthConfig = () => state().config
export const getTokenStore = () => state().tokens
/** Accounts need Postgres; without it only the instance password exists. */
export const getUserStore = () => state().users
export const getBreakGlassMode = () => state().breakGlass
export const getLoginLimiter = () => state().limiter

/** How long a member's role is trusted without asking the database again. A change from another replica arrives sooner, through NOTIFY. */
const MEMBER_TTL_MS = 15_000

/** A member as the gate sees them: from a short-lived cache (`clearMemberCache` on NOTIFY and after our own writes). */
export async function cachedMember(id: string): Promise<Member | null> {
  const s = state()
  const hit = s.members.get(id)
  if (hit && Date.now() - hit.at < MEMBER_TTL_MS) return hit.member
  const member = (await s.users?.get(id)) ?? null
  if (s.members.size > 1000) s.members.clear()
  s.members.set(id, { member, at: Date.now() })
  // At most one write an hour per person (the store checks), and not one per request: this runs only on a cache miss.
  if (member && !member.disabled) void s.users?.touch(id).catch(() => {})
  return member
}
export function clearMemberCache(id?: string) {
  const s = g.__bodashAuth
  if (!s) return
  if (id) s.members.delete(id)
  else s.members.clear()
}

/**
 * A sign-in link from `bodash new` / `bodash open` (`signLoginTicket`): valid for 10 minutes and once. "Once" is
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

/** Who is acting: what the audit log and `created_by` record, and what `requireRole` checks. */
export interface PortalActor {
  /** `auth-off`: no sign-in at all (development, the demo) — not the same thing as a disabled account. */
  kind: "user" | "break-glass" | "token" | "provider" | "auth-off"
  /** A user id or `BREAK_GLASS_ID`; null when unknown (a provider without an account). */
  id: string | null
  name: string
  role: Role | "break-glass"
}

export type Decision =
  | { ok: true; via: "auth-off" | "session" | "token" | "provider"; scopes: readonly string[]; who?: string; actor: PortalActor }
  | { ok: false; status: 401 | 403; message: string }

/** The instance password ranks as owner. */
export const roleRank = (r: Role | "break-glass") => (r === "break-glass" ? ROLE_RANK.owner : ROLE_RANK[r])
export const roleAtLeast = (r: Role | "break-glass", min: Role) => roleRank(r) >= ROLE_RANK[min]
const roleOfScopes = (scopes: readonly string[]): Role => (scopes.includes("admin") ? "admin" : scopes.includes("views:write") ? "editor" : "viewer")

const breakGlassActor = (name = "Instance password"): PortalActor => ({ kind: "break-glass", id: BREAK_GLASS_ID, name, role: "break-glass" })
const OFF_MESSAGE = "Signing in with the instance password is turned off here (BODASH_BREAK_GLASS=off). Sign in with your account."

export async function authorize(req: RequestInfo): Promise<Decision> {
  const s = state()
  const { config, tokens } = s
  if (!config.enabled) return { ok: true, via: "auth-off", scopes: ["admin"], actor: { kind: "auth-off", id: BREAK_GLASS_ID, name: "Local development", role: "break-glass" } }
  const isApi = req.pathname.startsWith("/api/")
  const needScope = () => (isApi ? requiredScope(req.method, req.pathname) : null)

  const session = readSession(config.secret, req.cookie)
  if (session) {
    if (session.u === BREAK_GLASS_ID) {
      const current = session.v === breakGlassVersion(config.secret, config.password)
      if (current && s.breakGlass !== "off") return { ok: true, via: "session", scopes: ["admin"], actor: breakGlassActor() }
    } else {
      const member = await cachedMember(session.u)
      if (member && !member.disabled && String(member.sessionVersion) === session.v) {
        const scopes = ROLE_SCOPES[member.role]
        const needed = needScope()
        if (needed && !scopeAllows(scopes, needed)) return { ok: false, status: 403, message: `Your role (${member.role}) does not allow this.` }
        return { ok: true, via: "session", scopes, actor: { kind: "user", id: member.id, name: member.name, role: member.role } }
      }
    }
  }

  const bearer = req.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (isApi && looksLikeToken(bearer)) {
    const checked = await tokens?.check(bearer)
    if (!checked || !checked.ok) {
      const why = checked && !checked.ok ? checked.reason : "unknown"
      return {
        ok: false,
        status: 401,
        message:
          why === "idle"
            ? "This token expired after days without use. Run `bodash login` for a new one."
            : why === "expired"
              ? "This token has expired. Run `bodash login` for a new one."
              : why === "owner-disabled"
                ? "The account this token belongs to is disabled."
                : "Invalid or revoked token",
      }
    }
    const { token, role } = checked
    let actor: PortalActor
    let scopes: readonly string[]
    if (role && token.userId) {
      const owner = await cachedMember(token.userId)
      // An account that exists through GitHub: its tokens do not outlive 30 days without GitHub confirming the membership.
      if (owner?.identityVerifiedAt && (owner.joinedVia === "github" || !owner.hasPassword) && Date.now() - Date.parse(owner.identityVerifiedAt) > MEMBERSHIP_MAX_AGE_MS)
        return { ok: false, status: 401, message: "Your GitHub membership could not be confirmed for 30 days. Sign in to BoDash with GitHub, then try again." }
      scopes = effectiveScopes(role, token.scopes)
      actor = { kind: "token", id: token.userId, name: owner?.name ?? token.name, role }
    } else {
      // A token from before accounts belongs to the instance password: it stops with it.
      if (s.breakGlass === "off") return { ok: false, status: 401, message: "This token belongs to the instance password, which is turned off here. Run `bodash login` for a token of your own." }
      scopes = token.scopes
      actor = breakGlassActor(token.name)
    }
    const needed = requiredScope(req.method, req.pathname)
    if (!scopeAllows(scopes, needed)) return { ok: false, status: 403, message: role && !scopeAllows(token.scopes, needed) ? `This token lacks the "${needed}" scope` : `This needs the "${needed}" scope, which the ${role ?? "token"} role does not have` }
    return { ok: true, via: "token", scopes, actor }
  }
  // An extra way to sign in (e.g. SSO), if one is registered: it brings its own scopes.
  const who = req.headers ? await authenticateWithProviders({ method: req.method, pathname: req.pathname, headers: req.headers }) : null
  if (who) {
    const needed = needScope() ?? "admin"
    return scopeAllows(who.scopes, needed)
      ? { ok: true, via: "provider", scopes: who.scopes, who: who.name, actor: { kind: "provider", id: null, name: who.name, role: roleOfScopes(who.scopes) } }
      : { ok: false, status: 403, message: `"${who.name}" lacks the "${needed}" scope` }
  }
  return { ok: false, status: 401, message: "Sign in required" }
}

export { OFF_MESSAGE as BREAK_GLASS_OFF_MESSAGE }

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

/** For route handlers that write: who is saving, as an id for `created_by` / audit (undefined when nobody is known, e.g. a provider without an account). */
export async function writerOf(req: Request): Promise<string | undefined> {
  const d = await authorize(requestInfo(req))
  return d.ok ? (d.actor.id ?? undefined) : undefined
}

/** One line in the audit log (who changed what). Never throws and does nothing without accounts: a log must not break the change it records. */
export async function recordAudit(actorId: string | null | undefined, action: string, target?: string, data?: unknown): Promise<void> {
  try {
    await getUserStore()?.audit.record({ actorId: actorId ?? null, action, target: target ?? null, data })
  } catch (e) {
    console.warn(`[bodash] audit write failed: ${(e as Error).message}`)
  }
}
