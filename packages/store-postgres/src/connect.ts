import type { BlockMigrations, ConnectionStore, PortalStore } from "@bodash/core"
import pg from "pg"
import { pgDb, type Db } from "./db"
import { createPostgresStore } from "./store"

/**
 * A Postgres store from a connection URL (BODASH_DATABASE_URL). Each process
 * keeps one small pool: on serverless every instance has its own, so keep
 * `max` low and put a pooler (Neon, Supabase, PgBouncer) in front.
 */
export function connectPostgresStore(url: string, opts: { connections: ConnectionStore; max?: number; blocks?: BlockMigrations }): { store: PortalStore; db: Db } {
  const pool = new pg.Pool({ connectionString: url, max: opts.max ?? 5, idleTimeoutMillis: 10_000 })
  // An idle client that loses its connection must not crash the process; the next query reconnects.
  pool.on("error", (err) => console.error(`[bodash] postgres pool: ${err.message}`))
  const db = pgDb(pool)
  return { store: createPostgresStore(db, { connections: opts.connections, blocks: opts.blocks }), db }
}

export const ENV_DATABASE_URL = "BODASH_DATABASE_URL"
export const ENV_DATABASE_POOL_MAX = "BODASH_DATABASE_POOL_MAX"
