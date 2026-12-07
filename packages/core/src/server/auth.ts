import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto"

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
/** What `bodash init` hands to the MCP server: everything the AI needs, nothing administrative. */
export const DEFAULT_TOKEN_SCOPES: Scope[] = ["read", "views:write", "data:read", "scan:write"]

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
    throw new Error(`Auth is required: set ${missing.join(" and ")} (\`bodash init\` generates them), or ${ENV_AUTH}=disabled to run without it on purpose.`)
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

export function signSession(secret: string, now = Date.now()): string {
  const payload = b64(Buffer.from(JSON.stringify({ exp: now + SESSION_TTL_MS })))
  return `${payload}.${b64(mac(secret, payload))}`
}

export function verifySession(secret: string, cookie: string | undefined, now = Date.now()): boolean {
  if (!cookie) return false
  const [payload, sig] = cookie.split(".")
  if (!payload || !sig) return false
  const expected = mac(secret, payload)
  const given = Buffer.from(sig, "base64url")
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false
  try {
    return (JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp: number }).exp > now
  } catch {
    return false
  }
}

/**
 * A one-time sign-in link (`/login?ticket=…`) that `bodash init` / `bodash open` opens, so nobody copies the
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
  if (/^\/api\/tokens(\/|$)/.test(pathname)) return "admin"
  if (/^\/api\/(data|sandbox\/query|blocks\/query)(\/|$)/.test(pathname)) return "data:read"
  if (!write) return "read"
  if (/^\/api\/(views|dashboard|sandbox-blocks)(\/|$)/.test(pathname)) return "views:write"
  if (/^\/api\/(scan|scans|repositories)(\/|$)/.test(pathname)) return "scan:write"
  return "admin"
}
