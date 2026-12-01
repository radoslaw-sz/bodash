import { createMemoryStore } from "@bodash/core/server"
import { describeStoreContract } from "@bodash/core/testing"
import pg from "pg"
import { afterAll, describe, it } from "vitest"
import { pgDb } from "./db"
import { createPostgresStore } from "./store"

/**
 * The store contract on a real Postgres server, with several connections per
 * pool, so locks are really contended (PGlite has one connection). Runs only
 * with BODASH_TEST_DATABASE_URL; each test gets its own schema.
 */
const url = process.env.BODASH_TEST_DATABASE_URL
const pools: pg.Pool[] = []
let n = 0

if (url) {
  const admin = new pg.Pool({ connectionString: url, max: 1 })
  pools.push(admin)
  describeStoreContract("postgres server", async (opts) => {
    const schema = `contract_${process.pid}_${Date.now()}_${n++}`
    await admin.query(`create schema ${schema}`)
    const pool = new pg.Pool({ connectionString: url, max: 8, options: `-c search_path=${schema}` })
    pools.push(pool)
    return createPostgresStore(pgDb(pool), { connections: createMemoryStore().connections, ...opts })
  })
  afterAll(async () => {
    const { rows } = await admin.query<{ nspname: string }>(`select nspname from pg_namespace where nspname like 'contract_${process.pid}_%'`)
    for (const r of rows) await admin.query(`drop schema ${r.nspname} cascade`)
    await Promise.all(pools.map((p) => p.end()))
  })
} else {
  describe("postgres server", () => it.skip("set BODASH_TEST_DATABASE_URL to run the store contract on a real server", () => {}))
}
