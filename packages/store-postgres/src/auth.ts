import { generateToken, hashToken, type Scope } from "@bodash/core/server"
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
}

interface TokenRow {
  id: string
  name: string
  scopes: string[]
  created_at: Date | string
  last_used_at: Date | string | null
  revoked_at: Date | string | null
}

const iso = (v: Date | string | null) => (v == null ? null : new Date(v).toISOString())
const toToken = (r: TokenRow): ApiToken => ({ id: r.id, name: r.name, scopes: r.scopes, createdAt: iso(r.created_at)!, lastUsedAt: iso(r.last_used_at), revokedAt: iso(r.revoked_at) })

export interface TokenStore {
  /** Creates a token; `secret` is the only time it can be read. */
  create(name: string, scopes: Scope[]): Promise<{ token: ApiToken; secret: string }>
  list(): Promise<ApiToken[]>
  revoke(id: string): Promise<boolean>
  /** The token behind a presented secret (null when unknown or revoked); records the use (at most once a minute). */
  verify(secret: string): Promise<ApiToken | null>
}

export function createTokenStore(db: Db): TokenStore {
  const ready = () => migrate(db)
  return {
    async create(name, scopes) {
      await ready()
      const secret = generateToken()
      const [row] = (await db.query<TokenRow>("insert into api_tokens (name, hash, scopes) values ($1, $2, $3) returning id, name, scopes, created_at, last_used_at, revoked_at", [name, hashToken(secret), scopes])).rows
      return { token: toToken(row!), secret }
    },
    async list() {
      await ready()
      return (await db.query<TokenRow>("select id, name, scopes, created_at, last_used_at, revoked_at from api_tokens order by created_at desc")).rows.map(toToken)
    },
    async revoke(id) {
      await ready()
      const r = await db.query<{ id: string }>("update api_tokens set revoked_at = now() where id = $1 and revoked_at is null returning id", [id])
      return r.rows.length > 0
    },
    async verify(secret) {
      await ready()
      const [row] = (
        await db.query<TokenRow>(
          "update api_tokens set last_used_at = case when last_used_at is null or last_used_at < now() - interval '1 minute' then now() else last_used_at end where hash = $1 and revoked_at is null returning id, name, scopes, created_at, last_used_at, revoked_at",
          [hashToken(secret)],
        )
      ).rows
      return row ? toToken(row) : null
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
