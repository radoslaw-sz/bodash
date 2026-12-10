import { DEFAULT_WORKSPACE_ID, generateToken, hashToken, isRole, type Role, type Scope } from "@bodash/core/server"
import type { Db } from "./db"
import { migrate } from "./migrations"

/**
 * API tokens and login attempts, in the database so every instance sees the
 * same state: a token revoked in the UI stops working everywhere at once, and
 * a brute-force lockout holds across replicas. Only SHA-256 hashes of tokens
 * are stored — the token itself is shown once, when it is created.
 */

export interface ApiToken {
  id: string
  name: string
  scopes: string[]
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
  /** The person it acts as; null = a token from before accounts (the instance password's). */
  userId: string | null
  /** Revoked after this many days without use; null = never. */
  idleTtlDays: number | null
  expiresAt: string | null
}

/** Tokens go unused for this long before they stop working, unless one is created without it (a deliberate choice). */
export const DEFAULT_TOKEN_IDLE_DAYS = 90
/** `last_used_at` is rewritten at most this often (the first-run screen watches it, so it is not lazier than a minute). */
export const TOKEN_USED_EVERY_MS = 60_000

interface TokenRow {
  id: string
  name: string
  scopes: string[]
  created_at: Date | string
  last_used_at: Date | string | null
  revoked_at: Date | string | null
  user_id: string | null
  idle_ttl_days: number | null
  expires_at: Date | string | null
}

const iso = (v: Date | string | null) => (v == null ? null : new Date(v).toISOString())
const toToken = (r: TokenRow): ApiToken => ({
  id: r.id,
  name: r.name,
  scopes: r.scopes,
  createdAt: iso(r.created_at)!,
  lastUsedAt: iso(r.last_used_at),
  revokedAt: iso(r.revoked_at),
  userId: r.user_id,
  idleTtlDays: r.idle_ttl_days,
  expiresAt: iso(r.expires_at),
})
const COLS = "t.id, t.name, t.scopes, t.created_at, t.last_used_at, t.revoked_at, t.user_id, t.idle_ttl_days, t.expires_at"

/** The answer of `check`: the token with its owner's role, or why it does not work (for the message a client sees). */
export type TokenCheck =
  | { ok: true; token: ApiToken; /** The owner's role; null for a token without an owner. */ role: Role | null }
  | { ok: false; reason: "unknown" | "owner-disabled" | "idle" | "expired" }

export interface TokenStore {
  /** Creates a token; `secret` is the only time it can be read. For a person: `userId`; `idleTtlDays: null` = never expires. */
  create(name: string, scopes: Scope[], opts?: { userId?: string; idleTtlDays?: number | null }): Promise<{ token: ApiToken; secret: string }>
  /** All tokens, or one person's. */
  list(opts?: { userId?: string }): Promise<ApiToken[]>
  /** Revokes a token (of `userId` only, when given). */
  revoke(id: string, userId?: string): Promise<boolean>
  /** The token behind a presented secret (null when unknown, revoked, expired or its owner is disabled); records the use. */
  verify(secret: string): Promise<ApiToken | null>
  /** `verify` with the owner's role and the reason a token does not work. */
  check(secret: string): Promise<TokenCheck>
}

export function createTokenStore(db: Db): TokenStore {
  const ready = () => migrate(db)
  return {
    async create(name, scopes, opts = {}) {
      await ready()
      const secret = generateToken()
      const idle = opts.idleTtlDays === undefined ? DEFAULT_TOKEN_IDLE_DAYS : opts.idleTtlDays
      const [row] = (
        await db.query<TokenRow>(
          `insert into api_tokens (name, hash, scopes, user_id, workspace_id, idle_ttl_days) values ($1, $2, $3, $4, $5, $6)
           returning id, name, scopes, created_at, last_used_at, revoked_at, user_id, idle_ttl_days, expires_at`,
          [name, hashToken(secret), scopes, opts.userId ?? null, opts.userId ? DEFAULT_WORKSPACE_ID : null, idle],
        )
      ).rows
      return { token: toToken(row!), secret }
    },
    async list(opts = {}) {
      await ready()
      const where = opts.userId ? "where t.user_id = $1" : ""
      return (await db.query<TokenRow>(`select ${COLS} from api_tokens t ${where} order by t.created_at desc`, opts.userId ? [opts.userId] : [])).rows.map(toToken)
    },
    async revoke(id, userId) {
      await ready()
      const r = await db.query<{ id: string }>("update api_tokens set revoked_at = now() where id = $1 and revoked_at is null and ($2::uuid is null or user_id = $2::uuid) returning id", [id, userId ?? null])
      return r.rows.length > 0
    },
    async verify(secret) {
      const c = await this.check(secret)
      return c.ok ? c.token : null
    },
    async check(secret): Promise<TokenCheck> {
      await ready()
      const [row] = (
        await db.query<TokenRow & { disabled_at: Date | string | null; owner_exists: boolean | null; role: string | null }>(
          `select ${COLS}, u.disabled_at, (u.id is not null) as owner_exists, m.role
           from api_tokens t left join users u on u.id = t.user_id
           left join memberships m on m.user_id = t.user_id and m.workspace_id = coalesce(t.workspace_id, $2::uuid)
           where t.hash = $1 and t.revoked_at is null`,
          [hashToken(secret), DEFAULT_WORKSPACE_ID],
        )
      ).rows
      if (!row) return { ok: false, reason: "unknown" }
      const token = toToken(row)
      if (token.userId && (!row.owner_exists || row.disabled_at || !isRole(row.role))) return { ok: false, reason: "owner-disabled" }
      const now = Date.now()
      if (token.expiresAt && Date.parse(token.expiresAt) <= now) return { ok: false, reason: "expired" }
      if (token.idleTtlDays != null && now - Date.parse(token.lastUsedAt ?? token.createdAt) > token.idleTtlDays * 86_400_000) return { ok: false, reason: "idle" }
      if (!token.lastUsedAt || now - Date.parse(token.lastUsedAt) > TOKEN_USED_EVERY_MS) {
        await db.query("update api_tokens set last_used_at = now() where id = $1 and (last_used_at is null or last_used_at < now() - ($2 || ' milliseconds')::interval)", [token.id, String(TOKEN_USED_EVERY_MS)])
        token.lastUsedAt = new Date(now).toISOString()
      }
      return { ok: true, token, role: isRole(row.role) ? row.role : null }
    },
  }
}

/** Failed-login limiter: 5 failures in 15 minutes lock the key for 15 minutes; the next block doubles, up to a day. */
export interface LoginLimiter {
  /** Seconds the key must still wait (0 = may try). */
  retryAfter(key: string): Promise<number>
  fail(key: string): Promise<void>
  succeed(key: string): Promise<void>
}

export const LOGIN_MAX_FAILURES = 5
export const LOGIN_WINDOW_MS = 15 * 60_000

export function createLoginLimiter(db: Db): LoginLimiter {
  const ready = () => migrate(db)
  return {
    async retryAfter(key) {
      await ready()
      const [row] = (await db.query<{ s: string | null }>("select extract(epoch from (blocked_until - now())) as s from login_attempts where key = $1 and blocked_until > now()", [key])).rows
      return row?.s ? Math.ceil(Number(row.s)) : 0
    },
    async fail(key) {
      await ready()
      await db.transaction(async (t) => {
        await t.query(
          `insert into login_attempts (key, failures, window_start) values ($1, 1, now())
           on conflict (key) do update set
             failures = case when login_attempts.window_start < now() - ($2 || ' milliseconds')::interval then 1 else login_attempts.failures + 1 end,
             window_start = case when login_attempts.window_start < now() - ($2 || ' milliseconds')::interval then now() else login_attempts.window_start end`,
          [key, String(LOGIN_WINDOW_MS)],
        )
        await t.query(
          "update login_attempts set blocked_until = now() + (least(86400000, $2::bigint * power(2, greatest(0, (failures - $3) / $3))) || ' milliseconds')::interval where key = $1 and failures >= $3 and (blocked_until is null or blocked_until < now())",
          [key, LOGIN_WINDOW_MS, LOGIN_MAX_FAILURES],
        )
      })
    },
    async succeed(key) {
      await ready()
      await db.query("delete from login_attempts where key = $1", [key])
    },
  }
}
