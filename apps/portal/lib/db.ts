import { connectDb, ENV_DATABASE_POOL_MAX, ENV_DATABASE_URL, type Db } from "@bodash/store-postgres"

/**
 * The one database pool of this process, shared by the store, the token store
 * and the login limiter (also between the proxy and the app, through
 * globalThis). Undefined without BODASH_DATABASE_URL (file store, dev).
 */
const g = globalThis as { __bodashDb?: Db }

export function getDb(): Db | undefined {
  const url = process.env[ENV_DATABASE_URL]
  if (!url) return undefined
  return (g.__bodashDb ??= connectDb(url, Number(process.env[ENV_DATABASE_POOL_MAX]) || undefined))
}
