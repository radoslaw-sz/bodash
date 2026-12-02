import { PGlite } from "@electric-sql/pglite"
import { afterAll, describe, expect, it } from "vitest"
import { createLoginLimiter, createTokenStore, LOGIN_MAX_FAILURES } from "./auth"
import { pgliteDb, type Db } from "./db"

const opened: Db[] = []
const fresh = async () => {
  const db = pgliteDb(await PGlite.create())
  opened.push(db)
  return db
}
afterAll(async () => {
  await Promise.all(opened.map((d) => d.close()))
})

describe("api tokens", () => {
  it("store only a hash, verify, record use and revoke at once", async () => {
    const db = await fresh()
    const tokens = createTokenStore(db)
    const { token, secret } = await tokens.create("laptop", ["read", "views:write"])
    expect(secret.startsWith("bdsh_")).toBe(true)
    const { rows } = await db.query<{ hash: string }>("select hash from api_tokens")
    expect(rows[0]!.hash).not.toContain(secret)
    expect((await tokens.verify(secret))?.id).toBe(token.id)
    expect((await tokens.list())[0]).toMatchObject({ name: "laptop", scopes: ["read", "views:write"] })
    expect((await tokens.list())[0]!.lastUsedAt).not.toBeNull()
    expect(await tokens.verify("bdsh_" + "x".repeat(30))).toBeNull()
    expect(await tokens.revoke(token.id)).toBe(true)
    expect(await tokens.verify(secret)).toBeNull()
    expect(await tokens.revoke(token.id)).toBe(false)
  })
})

describe("login limiter", () => {
  it("locks a key after repeated failures, shared through the database, and clears on success", async () => {
    const db = await fresh()
    const a = createLoginLimiter(db)
    const b = createLoginLimiter(db) // another replica
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) await a.fail("1.2.3.4")
    expect(await a.retryAfter("1.2.3.4")).toBe(0)
    await a.fail("1.2.3.4")
    expect(await b.retryAfter("1.2.3.4")).toBeGreaterThan(800)
    expect(await b.retryAfter("5.6.7.8")).toBe(0)
    await a.succeed("1.2.3.4")
    expect(await b.retryAfter("1.2.3.4")).toBe(0)
  })
})
