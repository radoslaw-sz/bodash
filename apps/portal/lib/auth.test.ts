import { PGlite } from "@electric-sql/pglite"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { BREAK_GLASS_ID, breakGlassVersion, signSession, type BreakGlassMode, type Role } from "@bodash/core/server"
import { breakGlassActor, createTokenStore, createUserStore, pgliteDb, type Db } from "@bodash/store-postgres"
import { authorize, clearMemberCache, recordAudit, writerOf } from "./auth"

const SECRET = "s".repeat(32)
const PASSWORD = "instance-pass"
const opened: Db[] = []
afterEach(async () => {
  await Promise.all(opened.splice(0).map((d) => d.close()))
})

/** The gate with real stores on an in-process Postgres; what `state()` would build from the environment. */
async function gate(breakGlass: BreakGlassMode = "form") {
  const db = pgliteDb(await PGlite.create())
  opened.push(db)
  const users = createUserStore(db)
  const tokens = createTokenStore(db)
  ;(globalThis as { __bodashAuth?: unknown }).__bodashAuth = {
    config: { enabled: true, password: PASSWORD, secret: SECRET },
    breakGlass,
    users,
    tokens,
    limiter: { retryAfter: async () => 0, fail: async () => {}, succeed: async () => {} },
    usedTickets: new Map(),
    members: new Map(),
  }
  const member = async (role: Role, email = `${role}@x.io`) => (await users.create({ email, name: email.split("@")[0]!, role })).member
  const cookieOf = (m: { id: string; sessionVersion: number }) => `bodash_session=${signSession(SECRET, { u: m.id, v: String(m.sessionVersion) })}`
  const asked = (cookie: string | undefined, method: string, pathname: string, extra: { authorization?: string; headers?: Headers } = {}) =>
    authorize({ method, pathname, cookie: cookie?.replace("bodash_session=", ""), ...extra })
  return { db, users, tokens, member, cookieOf, asked }
}

beforeEach(() => clearMemberCache())

describe("the gate", () => {
  it("lets nobody in without a session or token, whatever header they send", async () => {
    const g = await gate()
    expect(await g.asked(undefined, "GET", "/api/views")).toMatchObject({ ok: false, status: 401 })
    const forged = new Headers({ "x-bodash-actor": `${BREAK_GLASS_ID}.default.x`, "x-forwarded-user": "admin" })
    expect(await g.asked(undefined, "POST", "/api/views", { headers: forged })).toMatchObject({ ok: false, status: 401 })
  })

  it("gives each role what its scopes allow on the API", async () => {
    const g = await gate()
    const [v, e, a] = await Promise.all([g.member("viewer"), g.member("editor"), g.member("admin")])
    const can = async (m: typeof v, method: string, path: string) => (await g.asked(g.cookieOf(m), method, path)).ok
    expect(await can(v, "GET", "/api/views")).toBe(true)
    expect(await can(v, "GET", "/api/data/github/commits")).toBe(true)
    expect(await can(v, "POST", "/api/views")).toBe(false)
    expect(await can(v, "POST", "/api/scan")).toBe(false)
    expect(await can(e, "POST", "/api/views")).toBe(true)
    expect(await can(e, "POST", "/api/scan")).toBe(true)
    expect(await can(e, "GET", "/api/tokens/status")).toBe(false)
    expect(await can(a, "GET", "/api/tokens/status")).toBe(true)
    expect(await g.asked(g.cookieOf(v), "POST", "/api/views")).toMatchObject({ status: 403, message: expect.stringContaining("viewer") })
  })

  it("serves pages to every signed-in role and tells the actor", async () => {
    const g = await gate()
    const v = await g.member("viewer")
    const d = await g.asked(g.cookieOf(v), "GET", "/views/x")
    expect(d).toMatchObject({ ok: true, actor: { kind: "user", id: v.id, role: "viewer" } })
  })

  it("ends a session when the person is disabled, their password changes or the role changes", async () => {
    const g = await gate()
    const m = await g.member("editor")
    const cookie = g.cookieOf(m)
    expect((await g.asked(cookie, "GET", "/api/views")).ok).toBe(true)
    await g.users.setRole(breakGlassActor(), m.id, "viewer")
    clearMemberCache(m.id)
    expect(await g.asked(cookie, "POST", "/api/views")).toMatchObject({ ok: false, status: 403 }) // the role applies at once
    await g.users.setPassword(m.id, "scrypt$x")
    clearMemberCache(m.id)
    expect(await g.asked(cookie, "GET", "/api/views")).toMatchObject({ ok: false, status: 401 })
    const n = await g.member("editor", "n@x.io")
    await g.users.setDisabled(breakGlassActor(), n.id, true)
    clearMemberCache(n.id)
    expect(await g.asked(g.cookieOf(n), "GET", "/api/views")).toMatchObject({ ok: false, status: 401 })
  })
})

describe("the instance password", () => {
  it("signs in as break-glass; a changed password ends its sessions; a cookie from before accounts is not one", async () => {
    const g = await gate()
    const v = breakGlassVersion(SECRET, PASSWORD)
    const now = `bodash_session=${signSession(SECRET, { u: BREAK_GLASS_ID, v })}`
    expect(await g.asked(now, "POST", "/api/anything")).toMatchObject({ ok: true, actor: { kind: "break-glass", id: BREAK_GLASS_ID } })
    const legacy = `bodash_session=${signSession(SECRET, {} as never)}`
    expect(await g.asked(legacy, "GET", "/api/views")).toMatchObject({ ok: false, status: 401 })
    const stale = `bodash_session=${signSession(SECRET, { u: BREAK_GLASS_ID, v: breakGlassVersion(SECRET, "the-old-password") })}`
    expect(await g.asked(stale, "GET", "/api/views")).toMatchObject({ ok: false, status: 401 })
  })

  it("stops working altogether with BODASH_BREAK_GLASS=off: its sessions and the tokens that belonged to it", async () => {
    const g = await gate("off")
    const v = breakGlassVersion(SECRET, PASSWORD)
    expect((await g.asked(`bodash_session=${signSession(SECRET, { u: BREAK_GLASS_ID, v })}`, "GET", "/api/views")).ok).toBe(false)
    const { secret } = await g.tokens.create("old", ["read"]) // no owner = the instance password's
    expect(await g.asked(undefined, "GET", "/api/views", { authorization: `Bearer ${secret}` })).toMatchObject({ ok: false, status: 401, message: expect.stringContaining("instance password") })
    const m = await g.member("viewer")
    expect((await g.asked(g.cookieOf(m), "GET", "/api/views")).ok).toBe(true) // accounts are unaffected
  })

  it("is who the audit log names for its sessions and for tokens without an owner", async () => {
    const g = await gate()
    const { secret } = await g.tokens.create("project", ["read", "scan:write"])
    const session = signSession(SECRET, { u: BREAK_GLASS_ID, v: breakGlassVersion(SECRET, PASSWORD) })
    for (const headers of [{ authorization: `Bearer ${secret}` }, { cookie: `bodash_session=${session}` }]) {
      const by = await writerOf(new Request("http://x/api/scan", { method: "POST", headers: new Headers(Object.entries(headers) as [string, string][]) }))
      await recordAudit(by, "scan.submit", "repo")
    }
    const { rows } = await g.db.query<{ actor_id: string }>("select actor_id from audit_events where action = 'scan.submit'")
    expect(rows.map((r) => r.actor_id)).toEqual([BREAK_GLASS_ID, BREAK_GLASS_ID])
  })

  it("keeps working in form and cli-only modes for old tokens", async () => {
    for (const mode of ["form", "cli-only"] as const) {
      const g = await gate(mode)
      const { secret } = await g.tokens.create("old", ["read", "views:write"])
      expect((await g.asked(undefined, "POST", "/api/views", { authorization: `Bearer ${secret}` })).ok).toBe(true)
    }
  })
})

describe("tokens of people", () => {
  it("never do more than their owner's role, even with the admin scope", async () => {
    const g = await gate()
    const viewer = await g.member("viewer")
    const { secret } = await g.tokens.create("laptop", ["admin"], { userId: viewer.id })
    const bearer = { authorization: `Bearer ${secret}` }
    expect((await g.asked(undefined, "GET", "/api/views", bearer)).ok).toBe(true)
    expect(await g.asked(undefined, "POST", "/api/views", bearer)).toMatchObject({ ok: false, status: 403 })
    expect((await g.asked(undefined, "GET", "/api/tokens/status", bearer)).ok).toBe(false)
    const editor = await g.member("editor")
    const e = await g.tokens.create("laptop", ["read", "views:write"], { userId: editor.id })
    expect(await g.asked(undefined, "POST", "/api/views", { authorization: `Bearer ${e.secret}` })).toMatchObject({ ok: true, actor: { kind: "token", id: editor.id, role: "editor" } })
  })

  it("of an account that exists through GitHub stop 30 days after the last confirmed membership", async () => {
    const g = await gate()
    const m = (await g.users.create({ email: "gh@x.io", name: "gh", role: "editor", joinedVia: "github" })).member
    await g.users.identities.link("github", "1", m.id, "gh")
    const { secret } = await g.tokens.create("laptop", ["read"], { userId: m.id })
    const bearer = { authorization: `Bearer ${secret}` }
    expect((await g.asked(undefined, "GET", "/api/views", bearer)).ok).toBe(true)
    await g.db.query("update user_identities set last_verified_at = now() - interval '31 days'")
    clearMemberCache(m.id)
    expect(await g.asked(undefined, "GET", "/api/views", bearer)).toMatchObject({ ok: false, status: 401, message: expect.stringContaining("30 days") })
    // With a password the account does not depend on GitHub.
    const own = (await g.users.create({ email: "own@x.io", name: "own", role: "editor", passwordHash: "scrypt$x" })).member
    await g.users.identities.link("github", "2", own.id, "own")
    await g.db.query("update user_identities set last_verified_at = now() - interval '31 days'")
    const t = await g.tokens.create("laptop", ["read"], { userId: own.id })
    expect((await g.asked(undefined, "GET", "/api/views", { authorization: `Bearer ${t.secret}` })).ok).toBe(true)
  })

  it("stop when the owner is disabled, with a message that says why", async () => {
    const g = await gate()
    const m = await g.member("editor")
    const { secret } = await g.tokens.create("laptop", ["read"], { userId: m.id })
    await g.users.setDisabled(breakGlassActor(), m.id, true)
    expect(await g.asked(undefined, "GET", "/api/views", { authorization: `Bearer ${secret}` })).toMatchObject({ ok: false, status: 401, message: expect.stringContaining("disabled") })
  })

  it("expire after days unused with a message that says what to do", async () => {
    const g = await gate()
    const m = await g.member("editor")
    const { secret } = await g.tokens.create("laptop", ["read"], { userId: m.id })
    await g.db.query("update api_tokens set last_used_at = now() - interval '100 days'")
    expect(await g.asked(undefined, "GET", "/api/views", { authorization: `Bearer ${secret}` })).toMatchObject({ ok: false, status: 401, message: expect.stringContaining("bodash login") })
  })
})
