import { PGlite } from "@electric-sql/pglite"
import { randomBytes } from "node:crypto"
import { afterEach, describe, expect, it } from "vitest"
import { createKeyring } from "@bodash/core/server"
import { pgliteDb, type Db } from "./db"
import { createSignInStore, type GitHubApp } from "./sign-in"
import { breakGlassActor, createUserStore, type Actor } from "./users"

const opened: Db[] = []
afterEach(async () => {
  await Promise.all(opened.splice(0).map((d) => d.close()))
})
async function fresh() {
  const db = pgliteDb(await PGlite.create())
  opened.push(db)
  return db
}
const key = () => randomBytes(32).toString("base64")
const app: GitHubApp = { host: "https://github.com", appId: "1", clientId: "Iv1" }
const secrets = { clientSecret: "shh", privateKey: "-----BEGIN KEY-----" }
const admin: Actor = { id: "00000000-0000-4000-8000-0000000000aa", role: "admin" }
const editor: Actor = { id: "00000000-0000-4000-8000-0000000000bb", role: "editor" }

describe("the GitHub App settings", () => {
  it("keep the secrets encrypted and rotate them to a new key", async () => {
    const db = await fresh()
    const old = key()
    const store = createSignInStore(db, createKeyring(old))
    expect(await store.github()).toBeNull()
    await store.saveApp(admin, app, secrets)
    expect(await store.github()).toMatchObject({ config: { app, mode: "invited", orgs: [] }, secrets })
    // `escape`, not a text conversion: random ciphertext holds zero bytes now and then.
    const [row] = (await db.query<{ t: string }>("select encode(secret_ct, 'escape') || config::text as t from sign_in_providers")).rows
    expect(row!.t).not.toContain("shh")

    const next = createKeyring(key(), [old])
    expect(await createSignInStore(db, next).rotate()).toBe(1)
    expect((await createSignInStore(db, next).github())!.secrets).toEqual(secrets)
  })

  it("need a key to save an app", async () => {
    await expect(createSignInStore(await fresh()).saveApp(admin, app, secrets)).rejects.toThrow(/BODASH_ENCRYPTION_KEY/)
  })

  it("let only an owner replace or remove the app; replacing forgets organisations and teams", async () => {
    const store = createSignInStore(await fresh(), createKeyring(key()))
    await store.saveApp(admin, app, secrets)
    await store.addOrg(admin, { login: "acme", installationId: 5 })
    await store.saveRules(admin, { mode: "members", defaultRole: "editor", teams: [{ org: "acme", team: "platform", role: "admin" }] })
    const other = { ...app, appId: "2" }
    await expect(store.saveApp(admin, other, secrets)).rejects.toThrow(/owner/)
    await expect(store.remove(admin)).rejects.toThrow(/owner/)
    await store.saveApp(breakGlassActor(), other, secrets)
    expect((await store.github())!.config).toMatchObject({ app: other, orgs: [], teams: [], mode: "members" })
    expect(await store.remove(breakGlassActor())).toBe(true)
  })

  it("never let a team give owner, and refuse editors", async () => {
    const store = createSignInStore(await fresh(), createKeyring(key()))
    await expect(store.saveRules(editor, { mode: "invited", defaultRole: "viewer", teams: [] })).rejects.toThrow(/admin/)
    await expect(store.saveRules(admin, { mode: "invited", defaultRole: "viewer", teams: [{ org: "a", team: "b", role: "owner" as never }] })).rejects.toThrow(/never owner/)
    await expect(store.saveRules(admin, { mode: "invited", defaultRole: "admin" as never, teams: [] })).rejects.toThrow(/viewers or editors/)
  })

  it("let one replica at a time check memberships", async () => {
    const store = createSignInStore(await fresh())
    expect(await store.claimSync(60_000)).toBe(true)
    expect(await store.claimSync(60_000)).toBe(false)
    expect(await store.claimSync(0)).toBe(true)
  })

  it("can be switched off from the command line", async () => {
    const store = createSignInStore(await fresh(), createKeyring(key()))
    await store.setDisabled(null, true)
    expect((await store.github())!.config.disabled).toBe(true)
  })
})

describe("roles managed by a provider", () => {
  it("move only where the provider manages them, never to or from owner, and within the seats", async () => {
    const users = createUserStore(await fresh())
    const add = async (email: string, role: "viewer" | "owner", roleSource: "manual" | "sso") => (await users.create({ email, name: email, role, roleSource })).member
    const sso = await add("a@x.io", "viewer", "sso")
    const manual = await add("b@x.io", "viewer", "manual")
    const owner = await add("c@x.io", "owner", "sso")
    expect(await users.syncRole(sso.id, "editor", "acme/dev", { maxEditors: 1 })).toBeNull() // the owner holds the only seat
    expect(await users.syncRole(sso.id, "editor", "acme/dev")).toEqual({ from: "viewer", to: "editor" })
    expect(await users.syncRole(sso.id, "editor", "acme/dev")).toBeNull()
    expect(await users.syncRole(manual.id, "editor", "acme/dev")).toBeNull()
    expect(await users.syncRole(owner.id, "viewer", "acme")).toBeNull()
    await expect(users.followProvider(breakGlassActor(), owner.id)).rejects.toThrow(/owner/)
    expect((await users.followProvider(breakGlassActor(), manual.id)).roleSource).toBe("sso")
  })

  it("use an invitation made for an address once", async () => {
    const users = createUserStore(await fresh())
    await users.invites.create(breakGlassActor(), { role: "editor", email: "Jan@x.io" })
    await users.invites.create(breakGlassActor(), { role: "viewer" })
    expect(await users.invites.consumeFor("jan@x.io")).toMatchObject({ role: "editor" })
    expect(await users.invites.consumeFor("jan@x.io")).toBeNull()
  })
})
