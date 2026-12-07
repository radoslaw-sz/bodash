import { randomBytes } from "node:crypto"
import { PGlite } from "@electric-sql/pglite"
import { applyConnectorAliases } from "@bodash/core"
import { createKeyring } from "@bodash/core/server"
import { describeStoreContract } from "@bodash/core/testing"
import { afterAll, describe, expect, it, vi } from "vitest"
import { createPostgresConnectionStore, NOTIFY_CHANNEL, readSecretRef } from "./connections"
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

  it("list the others when a secret_ref variable is missing; get names the variable", async () => {
    const db = await freshDb()
    const c = createPostgresConnectionStore(db, createKeyring(key()))
    await c.save({ id: "github:default", connector: "github", credentials: { token: "t" } })
    await db.query("insert into connections (id, connector, secret_ref) values ('github:ref', 'github', 'env:BODASH_TEST_MISSING')")
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    expect((await c.list()).map((x) => [x.id, x.credentials])).toEqual([
      ["github:default", { token: "t" }],
      ["github:ref", {}],
    ])
    await c.list()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]![0])).toMatch(/github:ref.*BODASH_TEST_MISSING is not set/)
    warn.mockRestore()
    await expect(c.get("github:ref")).rejects.toThrow("Connection github:ref: environment variable BODASH_TEST_MISSING is not set")
    expect((await c.get("github:default"))?.credentials).toEqual({ token: "t" })
  })

  it("never quote a secret_ref variable's value in an error", () => {
    const env = { BAD: "ghp_super_secret", ARR: '["x"]', NUM: '{"token":1}', OK: '{"token":"x"}' }
    for (const name of ["BAD", "ARR", "NUM"]) {
      const r = readSecretRef("github:ref", `env:${name}`, env)
      expect("error" in r && r.error).toMatch(new RegExp(`variable ${name} (is not valid JSON|must hold)`))
      expect(JSON.stringify(r)).not.toContain("ghp_super_secret")
    }
    expect(readSecretRef("github:ref", "vault:kv/x", env)).toEqual({ error: "Connection github:ref: unsupported secret_ref (only env:NAME)" })
    expect(readSecretRef("github:ref", "env:OK", env)).toEqual({ credentials: { token: "x" } })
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

  it("survive a connector rename, then a key rotation, and stay readable throughout", async () => {
    const oldKey = key()
    const db = await freshDb()
    const before = createPostgresStore(db, { keyring: createKeyring(oldKey) })
    await before.connections.save({ id: "jira:work", connector: "jira", name: "Work", credentials: { token: "t-1" } })
    await before.state.setRepoConnection("github.com/acme/api", "jira", "jira:work")

    // 1. rename: jira → acme.jira (manifest.renamedFrom)
    expect(await applyConnectorAliases(before, { jira: "acme.jira" })).toEqual({ connections: 1, picks: 1 })
    expect((await before.connections.get("acme.jira:work"))?.credentials).toEqual({ token: "t-1" })
    expect((await before.state.get()).repoConnections["github.com/acme/api"]).toEqual({ "acme.jira": "acme.jira:work" })

    // 2. rotate: new key current, old key still readable
    const ring = createKeyring(key(), [oldKey])
    const after = createPostgresStore(db, { keyring: ring })
    const conns = createPostgresConnectionStore(db, ring)
    expect((await after.connections.get("acme.jira:work"))?.credentials).toEqual({ token: "t-1" })
    expect(await conns.rotate()).toBe(1)

    // 3. readable with the new key alone
    const only = createPostgresStore(db, { keyring: createKeyring(ring.keys.get(ring.currentId)!.toString("base64")) })
    expect((await only.connections.get("acme.jira:work"))?.credentials).toEqual({ token: "t-1" })
    expect(await only.connections.get("jira:work")).toBeUndefined()
  })
})
