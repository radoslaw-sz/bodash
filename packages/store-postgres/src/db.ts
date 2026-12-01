import type { Pool, PoolClient } from "pg"

/**
 * The little the store needs from a database: queries and transactions.
 * Production uses a node-postgres Pool (`pgDb`); tests use PGlite
 * (`pgliteDb`, in-process Postgres) through the same code.
 */
export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
}

export interface Db extends Queryable {
  /** Runs `fn` in one transaction (BEGIN … COMMIT, ROLLBACK when it throws). Do not call the store from inside `fn`. */
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>
  close(): Promise<void>
}

export function pgDb(pool: Pool): Db {
  return {
    query: async (sql, params) => pool.query(sql, params as unknown[]) as never,
    async transaction(fn) {
      const client: PoolClient = await pool.connect()
      try {
        await client.query("BEGIN")
        const result = await fn({ query: async (sql, params) => client.query(sql, params as unknown[]) as never })
        await client.query("COMMIT")
        return result
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {})
        throw err
      } finally {
        client.release()
      }
    },
    close: () => pool.end(),
  }
}

/** Structural type of a PGlite instance (only what the adapter uses), so PGlite stays a dev dependency. */
export interface PGliteLike {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
  transaction<T>(fn: (tx: { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> }) => Promise<T>): Promise<T>
  close(): Promise<void>
}

export function pgliteDb(db: PGliteLike): Db {
  return {
    query: (sql, params) => db.query(sql, params),
    transaction: (fn) => db.transaction((tx) => fn({ query: (sql, params) => tx.query(sql, params) })),
    close: () => db.close(),
  }
}
