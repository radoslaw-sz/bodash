import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto"

/**
 * Minimal auth for the Portal (docs/DEPLOY.md). In a production build it is
 * always on: one admin password for the UI (signed session cookie) and API
 * tokens (`bdsh_…`, hashed in the database, narrow scopes, revocable) for the
 * CLI and MCP. Turning it off needs an explicit `BODASH_AUTH=disabled`; the
 * decision never depends on the address the instance is exposed on.
 */

export const ENV_AUTH = "BODASH_AUTH"
export const ENV_ADMIN_PASSWORD = "BODASH_ADMIN_PASSWORD"
export const ENV_AUTH_SECRET = "BODASH_AUTH_SECRET"

export const SCOPES = ["read", "views:write", "data:read", "scan:write", "admin"] as const
export type Scope = (typeof SCOPES)[number]
/** What `bodash new` hands to the MCP server: everything the AI needs, nothing administrative. */
export const DEFAULT_TOKEN_SCOPES: Scope[] = ["read", "views:write", "data:read", "scan:write"]

/**
 * Roles (docs/USERS.md). Cumulative: each one holds everything below it. Data, not a switch.
 * `owner` = admin, and may give and take away the `owner` role.
 */
export const ROLES = ["viewer", "editor", "admin", "owner"] as const
export type Role = (typeof ROLES)[number]
export const ROLE_SCOPES: Record<Role, readonly Scope[]> = {
  viewer: ["read", "data:read"],
  editor: ["read", "data:read", "views:write", "scan:write"],
  admin: ["read", "data:read", "views:write", "scan:write", "admin"],
  owner: ["read", "data:read", "views:write", "scan:write", "admin"],
}
export const ROLE_RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 }
export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v)
/** A seat is what a limit counts: editors and above. */
export const countsAsSeat = (role: Role) => ROLE_RANK[role] >= ROLE_RANK.editor

/** What a token may do: its own scopes, never more than its owner's role. An `admin` token = everything the role has. */
export function effectiveScopes(role: Role, tokenScopes: readonly string[]): Scope[] {
  const allowed = ROLE_SCOPES[role]
  return tokenScopes.includes("admin") ? [...allowed] : allowed.filter((s) => tokenScopes.includes(s))
}

/** The instance password's principal ("break-glass"): a fixed id, so audit rows and `created_by` have a uuid for it. */
export const BREAK_GLASS_ID = "00000000-0000-4000-8000-000000000001"
/** The one workspace of an instance. The UI never mentions it; every membership row carries it. */
export const DEFAULT_WORKSPACE_ID = "00000000-0000-4000-8000-000000000002"
export const ENV_BREAK_GLASS = "BODASH_BREAK_GLASS"
export type BreakGlassMode = "form" | "cli-only" | "off"
export function breakGlassMode(env: NodeJS.ProcessEnv = process.env): BreakGlassMode {
  const v = env[ENV_BREAK_GLASS]
  if (v === undefined || v === "" || v === "form") return "form"
  if (v === "cli-only" || v === "off") return v
  throw new Error(`${ENV_BREAK_GLASS} must be form, cli-only or off (got "${v}").`)
}

export type RoleDecision = { ok: true } | { ok: false; reason: string }

/**
 * Who may give which role (docs/USERS.md D2a). Roles up to the actor's own can be given; the role of someone who
 * has one can only be changed from above (an owner may change another owner). The instance password ranks as owner.
 * `target` = the member's current role, absent for a new member or an invitation.
 */
export function canAssignRole(actor: Role | "break-glass", target: Role | undefined, role: Role): RoleDecision {
  const rank = actor === "break-glass" ? ROLE_RANK.owner : ROLE_RANK[actor]
  if (ROLE_RANK[role] > rank) return { ok: false, reason: role === "owner" ? "Only an owner can give the owner role." : `You cannot give a role above your own (${actor}).` }
  if (target && rank < ROLE_RANK.owner && ROLE_RANK[target] >= rank) return { ok: false, reason: `You cannot change the role of someone who is ${target === actor ? "your equal" : target}.` }
  return { ok: true }
}

export const TOKEN_PREFIX = "bdsh_"
export const SESSION_COOKIE = "bodash_session"
export const SESSION_TTL_MS = 7 * 24 * 3600 * 1000

export type AuthConfig = { enabled: false; reason: string } | { enabled: true; password: string; secret: string }

/** Decides whether auth is on. Throws (so the process refuses to start) when it should be on and is not configured. */
export function authConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  if (env[ENV_AUTH] === "disabled") return { enabled: false, reason: `${ENV_AUTH}=disabled` }
  if (env.BODASH_DEMO === "1") return { enabled: false, reason: "public demo (read-only)" }
  if (env.NODE_ENV !== "production") return { enabled: false, reason: "development build" }
  const password = env[ENV_ADMIN_PASSWORD]
  const secret = env[ENV_AUTH_SECRET]
  const missing = [!password && ENV_ADMIN_PASSWORD, !secret && ENV_AUTH_SECRET].filter(Boolean)
  if (missing.length)
    throw new Error(`Auth is required: set ${missing.join(" and ")} (\`bodash new\` generates them), or ${ENV_AUTH}=disabled to run without it on purpose.`)
  if (secret!.length < 32) throw new Error(`${ENV_AUTH_SECRET} must be at least 32 characters (\`openssl rand -base64 32\`).`)
  return { enabled: true, password: password!, secret: secret! }
}

const b64 = (b: Buffer) => b.toString("base64url")
const mac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest()

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest()
  const hb = createHash("sha256").update(b).digest()
  return timingSafeEqual(ha, hb)
}

const SCRYPT = { N: 1 << 16, r: 8, p: 1 } as const
const scryptAsync = (password: string, salt: Buffer, N: number, r: number, p: number, len: number) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password.normalize("NFKC"), salt, len, { N, r, p, maxmem: 256 * N * r }, (e, k) => (e ? reject(e) : resolve(k))))

/** `scrypt$N$r$p$salt$hash`: the parameters travel with the hash, so they can be raised later (`passwordNeedsRehash`). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scryptAsync(password, salt, SCRYPT.N, SCRYPT.r, SCRYPT.p, 32)
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${b64(salt)}$${b64(key)}`
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  const [alg, N, r, p, salt, hash] = (stored ?? "").split("$")
  if (alg !== "scrypt" || !N || !r || !p || !salt || !hash) return false
  const [n, rr, pp] = [Number(N), Number(r), Number(p)]
  // The parameters come from our own database, but a bad row must never be able to ask for gigabytes.
  if (!Number.isInteger(n) || n < 2 || n > 1 << 20 || !Number.isInteger(rr) || rr < 1 || rr > 32 || !Number.isInteger(pp) || pp < 1 || pp > 16) return false
  const expected = Buffer.from(hash, "base64url")
  const key = await scryptAsync(password, Buffer.from(salt, "base64url"), n, rr, pp, expected.length)
  return key.length === expected.length && timingSafeEqual(key, expected)
}

export function passwordNeedsRehash(stored: string): boolean {
  const [, N, r, p] = stored.split("$")
  return Number(N) !== SCRYPT.N || Number(r) !== SCRYPT.r || Number(p) !== SCRYPT.p
}

export const MAX_NAME_LENGTH = 80
/** A person's name as it is shown (view authors, the user list): not empty, not a paragraph. */
export const nameProblem = (name: string): string | undefined => (!name.trim() ? "Tell us your name." : name.trim().length > MAX_NAME_LENGTH ? `Use at most ${MAX_NAME_LENGTH} characters for the name.` : undefined)

export const MIN_PASSWORD_LENGTH = 10
export const passwordProblem = (pw: string): string | undefined => (pw.length < MIN_PASSWORD_LENGTH ? `Use at least ${MIN_PASSWORD_LENGTH} characters.` : pw.length > 1000 ? "That password is too long." : undefined)

/** One-time links: an invitation to join, or a password reset. Only the hash is stored. */
export const INVITE_PREFIX = "bdinv_"
export const INVITE_TTL_MS = 7 * 24 * 3600 * 1000
export const generateInvite = () => `${INVITE_PREFIX}${randomBytes(24).toString("base64url")}`
export const looksLikeInvite = (s: string | null | undefined): s is string => !!s && s.startsWith(INVITE_PREFIX) && s.length > INVITE_PREFIX.length + 20

/** Who a session cookie belongs to, and the version that ends it: a user's id and `session_version`, or the instance password's. */
export interface SessionWho {
  /** User id, or `BREAK_GLASS_ID`. */
  u: string
  v: string
}

export function signSession(secret: string, who: SessionWho, now = Date.now()): string {
  const payload = b64(Buffer.from(JSON.stringify({ ...who, exp: now + SESSION_TTL_MS })))
  return `${payload}.${b64(mac(secret, payload))}`
}

/** The session behind a cookie, or null when it is missing, forged, expired or names nobody (a cookie of a version before accounts). */
export function readSession(secret: string, cookie: string | undefined, now = Date.now()): (SessionWho & { exp: number }) | null {
  if (!cookie) return null
  const [payload, sig] = cookie.split(".")
  if (!payload || !sig) return null
  const expected = mac(secret, payload)
  const given = Buffer.from(sig, "base64url")
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const p = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SessionWho & { exp?: number }
    if (typeof p.exp !== "number" || p.exp <= now || typeof p.u !== "string" || typeof p.v !== "string") return null
    return { exp: p.exp, u: p.u, v: p.v }
  } catch {
    return null
  }
}

export const verifySession = (secret: string, cookie: string | undefined, now = Date.now()) => readSession(secret, cookie, now) !== null

/** The version of the instance password's sessions: it follows the password, so changing `BODASH_ADMIN_PASSWORD` ends every one of them. */
export const breakGlassVersion = (secret: string, password: string) => b64(mac(secret, `break-glass.${password}`)).slice(0, 22)

/**
 * A one-time sign-in link (`/login?ticket=…`) that `bodash new` / `bodash open` opens, so nobody copies the
 * admin password. Signed with the session secret, but under its own label: a ticket is never a valid session
 * cookie, nor a cookie a valid ticket. Short-lived; the Portal also refuses a `jti` it has seen.
 */
export const LOGIN_TICKET_TTL_MS = 10 * 60 * 1000
const TICKET_LABEL = "login-ticket."

export function signLoginTicket(secret: string, now = Date.now()): string {
  const payload = b64(Buffer.from(JSON.stringify({ t: "login", exp: now + LOGIN_TICKET_TTL_MS, jti: b64(randomBytes(12)) })))
  return `${payload}.${b64(mac(secret, TICKET_LABEL + payload))}`
}

export function verifyLoginTicket(secret: string, ticket: string | null | undefined, now = Date.now()): { jti: string; exp: number } | undefined {
  if (!ticket) return undefined
  const [payload, sig] = ticket.split(".")
  if (!payload || !sig) return undefined
  const expected = mac(secret, TICKET_LABEL + payload)
  const given = Buffer.from(sig, "base64url")
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined
  try {
    const p = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { t?: string; exp?: number; jti?: string }
    return p.t === "login" && typeof p.exp === "number" && p.exp > now && typeof p.jti === "string" ? { jti: p.jti, exp: p.exp } : undefined
  } catch {
    return undefined
  }
}

export const generateToken = () => `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex")
export const looksLikeToken = (s: string | null | undefined): s is string => !!s && s.startsWith(TOKEN_PREFIX) && s.length > TOKEN_PREFIX.length + 20

export const parseScopes = (raw: string): Scope[] => {
  const list = raw.split(/[ ,]+/).filter(Boolean)
  const bad = list.filter((s) => !(SCOPES as readonly string[]).includes(s))
  if (bad.length) throw new Error(`Unknown scope: ${bad.join(", ")} (valid: ${SCOPES.join(", ")})`)
  return list as Scope[]
}

export const scopeAllows = (granted: readonly string[], needed: Scope) => granted.includes("admin") || granted.includes(needed)

/** The scope a request needs. Sessions (the admin in the UI) are allowed everything. */
export function requiredScope(method: string, pathname: string): Scope {
  const write = !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())
  // Which tokens exist and when they were used: for the admin only, even to read.
  if (/^\/api\/(tokens|users)(\/|$)/.test(pathname)) return "admin"
  if (/^\/api\/(data|sandbox\/query|blocks\/query)(\/|$)/.test(pathname)) return "data:read"
  if (!write) return "read"
  if (/^\/api\/(views|dashboard|sandbox-blocks)(\/|$)/.test(pathname)) return "views:write"
  if (/^\/api\/(scan|scans|repositories)(\/|$)/.test(pathname)) return "scan:write"
  return "admin"
}
