import { randomBytes } from "node:crypto"
import { PGlite } from "@electric-sql/pglite"
import { createKeyring } from "@bodash/core/server"
import { describeStoreContract } from "@bodash/core/testing"
import { afterAll, describe, expect, it } from "vitest"
import { createPostgresConnectionStore, NOTIFY_CHANNEL } from "./connections"
import { pgliteDb, type Db } from "./db"
import { migrate } from "./migrations"
import { createPostgresStore } from "./store"

const opened: Db[] = []
const freshDb = async () => {
  const db = pgliteDb(await PGlite.create())
  opened.push(db)
  await migrate(db)
  return db
}
afterAll(async () => {
  await Promise.all(opened.map((db) => db.close()))
})
const key = () => randomBytes(32).toString("base64")

// The whole store contract with credentials encrypted in the database.
describeStoreContract("postgres (PGlite, encrypted connections)", async (opts) => createPostgresStore(await freshDb(), { keyring: createKeyring(key()), ...opts }))

describe("encrypted connections", () => {
  it("never keep credentials in plain text", async () => {
    const db = await freshDb()
    const c = createPostgresConnectionStore(db, createKeyring(key()))
    await c.save({ id: "github:default", connector: "github", credentials: { token: "ghp_super_secret" } })
    const { rows } = await db.query<{ secret_ct: Uint8Array }>("select secret_ct from connections")
    expect(Buffer.from(rows[0]!.secret_ct).toString("utf8")).not.toContain("ghp_super_secret")
    expect((await c.get("github:default"))?.credentials).toEqual({ token: "ghp_super_secret" })
  })

  it("stay readable after the connection id changes (AAD is the uid)", async () => {
    const db = await freshDb()
    const c = createPostgresConnectionStore(db, createKeyring(key()))
    await c.save({ id: "old:default", connector: "old", credentials: { token: "t" } })
    await db.query("update connections set id = 'new:default', connector = 'new' where id = 'old:default'")
    expect((await c.get("new:default"))?.credentials).toEqual({ token: "t" })
  })

  it("rotate to a new key, read with the old one meanwhile", async () => {
    const db = await freshDb()
    const oldKey = key()
    await createPostgresConnectionStore(db, createKeyring(oldKey)).save({ id: "vercel:default", connector: "vercel", credentials: { token: "v" } })
    const next = createKeyring(key(), [oldKey])
    const c = createPostgresConnectionStore(db, next)
    expect((await c.get("vercel:default"))?.credentials).toEqual({ token: "v" })
    expect(Object.keys(await c.keyReport())).not.toContain(next.currentId)
    expect(await c.rotate()).toBe(1)
    expect(await c.rotate()).toBe(0)
    expect(await c.keyReport()).toEqual({ [next.currentId]: 1 })
    // The old key is no longer needed.
    expect((await createPostgresConnectionStore(db, createKeyring(next.keys.get(next.currentId)!.toString("base64"))).get("vercel:default"))?.credentials).toEqual({ token: "v" })
  })

  it("canary: passes with the right key, fails with another", async () => {
    const db = await freshDb()
    const k = key()
    expect(await createPostgresConnectionStore(db, createKeyring(k)).checkKey()).toEqual({ ok: true })
    expect(await createPostgresConnectionStore(db, createKeyring(k)).checkKey()).toEqual({ ok: true })
    const bad = await createPostgresConnectionStore(db, createKeyring(key())).checkKey()
    expect(bad.ok).toBe(false)
  })

  it("read credentials from an env variable (secret_ref)", async () => {
    const db = await freshDb()
    const c = createPostgresConnectionStore(db, createKeyring(key()))
    process.env.BODASH_TEST_REF = JSON.stringify({ token: "from-env" })
    await db.query("insert into connections (id, connector, secret_ref) values ('github:ref', 'github', 'env:BODASH_TEST_REF')")
    expect((await c.get("github:ref"))?.credentials).toEqual({ token: "from-env" })
    delete process.env.BODASH_TEST_REF
  })

  it("announce every write on the notification channel, once committed", async () => {
    const pg = await PGlite.create()
    const db = pgliteDb(pg)
    opened.push(db)
    await migrate(db)
    const seen: string[] = []
    await pg.listen(NOTIFY_CHANNEL, (payload) => void seen.push(payload))
    const c = createPostgresConnectionStore(db, createKeyring(key()))
    await c.save({ id: "github:n", connector: "github", credentials: { token: "x" } })
    await c.delete("github:n")
    await new Promise((r) => setTimeout(r, 50))
    expect(seen).toEqual(["connection:github:n", "connection:github:n"])
  })
})
