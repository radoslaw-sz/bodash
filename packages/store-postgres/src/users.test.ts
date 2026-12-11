import { PGlite } from "@electric-sql/pglite"
import pg from "pg"
import { afterEach, describe, expect, it } from "vitest"
import { BREAK_GLASS_ID, DEFAULT_WORKSPACE_ID } from "@bodash/core/server"
import { createTokenStore, DEFAULT_TOKEN_IDLE_DAYS } from "./auth"
import { pgDb, pgliteDb, type Db } from "./db"
import { MIGRATIONS, migrate } from "./migrations"
import { breakGlassActor, createUserStore, UserError, type Actor } from "./users"

/**
 * One database per test: in-process Postgres (PGlite), or, with BODASH_TEST_DATABASE_URL, a schema of a real server
 * (several connections, real advisory locks and `LISTEN`/`NOTIFY` types), dropped afterwards.
 */
const url = process.env.BODASH_TEST_DATABASE_URL
const opened: Db[] = []
const cleanups: (() => Promise<void>)[] = []
let n = 0
const fresh = async () => {
  if (url) {
    const schema = `users_${process.pid}_${Date.now()}_${n++}`
    const admin = new pg.Pool({ connectionString: url, max: 1 })
    await admin.query(`create schema ${schema}`)
    const pool = new pg.Pool({ connectionString: url, max: 6, options: `-c search_path=${schema}` })
    cleanups.push(async () => {
      await pool.end()
      await admin.query(`drop schema ${schema} cascade`)
      await admin.end()
    })
    return pgDb(pool)
  }
  const db = pgliteDb(await PGlite.create())
  opened.push(db)
  return db
}
// Closed right after each test: dozens of open PGlite instances exhaust the worker's memory.
afterEach(async () => {
  await Promise.all(opened.splice(0).map((d) => d.close()))
  for (const c of cleanups.splice(0)) await c()
})

const person = (email: string, role: "viewer" | "editor" | "admin" | "owner" = "viewer") => ({ email, name: email.split("@")[0]!, role })
const asMember = (m: { id: string; role: "viewer" | "editor" | "admin" | "owner" }): Actor => ({ id: m.id, role: m.role })

describe("migration 3", () => {
  it("adds accounts to a database that already holds the earlier schema and its data", async () => {
    const db = await fresh()
    // The state of a release before accounts: migrations 1-2 applied, a view and a token in it.
    await db.transaction(async (tx) => {
      await tx.query("create table schema_migrations (version integer primary key, name text not null, applied_at timestamptz not null default now())")
      for (const m of MIGRATIONS.filter((x) => x.version < 3)) {
        for (const stmt of m.sql.split(";").map((x) => x.trim()).filter(Boolean)) await tx.query(stmt)
        await tx.query("insert into schema_migrations (version, name) values ($1, $2)", [m.version, m.name])
      }
      await tx.query("insert into views (id, spec) values ('old', '{}'::jsonb)")
      await tx.query("insert into api_tokens (name, hash, scopes) values ('laptop', 'h', '{read}')")
    })
    await migrate(db)
    expect((await db.query("select id from views")).rows).toHaveLength(1)
    expect((await db.query<{ user_id: string | null }>("select user_id from api_tokens")).rows[0]!.user_id).toBeNull()
    expect((await db.query<{ id: string }>("select id from workspaces")).rows[0]!.id).toBe(DEFAULT_WORKSPACE_ID)
  })
})

describe("members", () => {
  it("are created with a role, found by email in any case, and refuse a second account for one address", async () => {
    const users = createUserStore(await fresh())
    const { member } = await users.create(person("Jane@Acme.com", "editor"))
    expect(member).toMatchObject({ role: "editor", emailVerified: false, disabled: false, joinedVia: "invite", roleSource: "manual" })
    expect((await users.byEmail("jane@acme.COM"))?.id).toBe(member.id)
    await expect(users.create(person("jane@acme.com"))).rejects.toThrow(/already has an account/)
    await expect(users.create(person("nope"))).rejects.toThrow(/email/)
    expect(await users.list()).toHaveLength(1)
  })

  it("never let the limit of seats fail a sign-in: the newcomer is a viewer instead", async () => {
    const users = createUserStore(await fresh())
    await users.create(person("a@x.io", "editor"), { maxEditors: 1 })
    const b = await users.create(person("b@x.io", "editor"), { maxEditors: 1 })
    expect(b).toMatchObject({ downgraded: true, member: { role: "viewer" } })
    expect((await users.create(person("c@x.io", "viewer"), { maxEditors: 1 })).downgraded).toBe(false)
    expect(await users.seatsUsed()).toBe(1)
  })

  it("hold seats until disabled; a disabled account does not count and cannot be enabled without a seat", async () => {
    const users = createUserStore(await fresh())
    const rules = { maxEditors: 1 }
    const a = (await users.create(person("a@x.io", "editor"), rules)).member
    await users.setDisabled(breakGlassActor(), a.id, true, rules)
    expect(await users.seatsUsed()).toBe(0)
    const b = (await users.create(person("b@x.io", "editor"), rules)).member
    expect(b.role).toBe("editor")
    await expect(users.setDisabled(breakGlassActor(), a.id, false, rules)).rejects.toMatchObject({ code: "no-seat" })
  })
})

describe("who may change roles", () => {
  it("an admin cannot make themselves owner, change an owner or an equal, but can change an editor", async () => {
    const users = createUserStore(await fresh())
    const admin = (await users.create(person("admin@x.io", "admin"))).member
    const owner = (await users.create(person("owner@x.io", "owner"))).member
    const admin2 = (await users.create(person("admin2@x.io", "admin"))).member
    const editor = (await users.create(person("e@x.io", "editor"))).member
    await expect(users.setRole(asMember(admin), admin.id, "owner")).rejects.toThrow(UserError)
    await expect(users.setRole(asMember(admin), owner.id, "viewer")).rejects.toThrow(/cannot change/)
    await expect(users.setRole(asMember(admin), admin2.id, "viewer")).rejects.toThrow(/cannot change/)
    await expect(users.setRole(asMember(admin), editor.id, "owner")).rejects.toThrow(/owner/)
    expect((await users.setRole(asMember(admin), editor.id, "admin")).role).toBe("admin")
    expect((await users.setRole(asMember(owner), admin2.id, "owner")).role).toBe("owner")
    expect((await users.get(owner.id))?.role).toBe("owner")
  })

  it("an admin cannot disable an owner or themselves", async () => {
    const users = createUserStore(await fresh())
    const admin = (await users.create(person("admin@x.io", "admin"))).member
    const owner = (await users.create(person("owner@x.io", "owner"))).member
    await expect(users.setDisabled(asMember(admin), owner.id, true)).rejects.toThrow(/cannot disable/)
    await expect(users.setDisabled(asMember(admin), admin.id, true)).rejects.toThrow(/own account/)
  })

  it("moving a role by hand makes it manual; taking a seat respects the limit", async () => {
    const users = createUserStore(await fresh())
    const m = (await users.create({ ...person("s@x.io", "viewer"), roleSource: "sso", roleSourceRef: "GitHub team platform" })).member
    expect(m).toMatchObject({ roleSource: "sso", roleSourceRef: "GitHub team platform" })
    await users.create(person("e@x.io", "editor"), { maxEditors: 1 })
    await expect(users.setRole(breakGlassActor(), m.id, "editor", { maxEditors: 1 })).rejects.toMatchObject({ code: "no-seat" })
    const same = await users.setRole(breakGlassActor(), m.id, "viewer")
    expect(same).toMatchObject({ roleSource: "manual", roleSourceRef: null })
  })

  it("keeps the last owner when the instance password cannot sign in", async () => {
    const users = createUserStore(await fresh())
    const o = (await users.create(person("o@x.io", "owner"))).member
    const rules = { requireOwner: true }
    await expect(users.setRole(breakGlassActor(), o.id, "admin", rules)).rejects.toMatchObject({ code: "last-owner" })
    await expect(users.setDisabled(breakGlassActor(), o.id, true, rules)).rejects.toMatchObject({ code: "last-owner" })
    expect((await users.setRole(breakGlassActor(), o.id, "admin")).role).toBe("admin") // fine while the instance password exists
  })
})

describe("sessions end when the account changes", () => {
  it("a new password, disabling and enabling each bump the session version", async () => {
    const users = createUserStore(await fresh())
    const m = (await users.create(person("p@x.io", "viewer"))).member
    const v0 = m.sessionVersion
    const v1 = await users.setPassword(m.id, "scrypt$x")
    expect((await users.get(m.id))!.sessionVersion).toBe(v1)
    const v1b = await users.endSessions(m.id)
    expect(v1b).toBe(v1 + 1)
    await expect(users.endSessions("00000000-0000-4000-8000-00000000dead")).rejects.toThrow(/No such/)
    await users.setDisabled(breakGlassActor(), m.id, true)
    const v2 = (await users.get(m.id))!.sessionVersion
    expect(v1).toBeGreaterThan(v0)
    expect(v2).toBeGreaterThan(v1b)
    expect((await users.get(m.id))).toMatchObject({ disabled: true, hasPassword: true })
  })

  it("refuse an empty or overlong name", async () => {
    const db = await fresh()
    const users = createUserStore(db)
    const long = "x".repeat(81)
    await expect(users.create({ email: "n@x.test", name: long, role: "viewer" })).rejects.toThrow(/at most 80/)
    const { member } = await users.create({ email: "n@x.test", name: "  Nia ", role: "viewer" })
    expect(member.name).toBe("Nia")
    await expect(users.setName(member.id, "   ")).rejects.toThrow(/your name/)
    await expect(users.setName(member.id, long)).rejects.toThrow(/at most 80/)
    await users.setName(member.id, "Nia N")
    expect((await users.get(member.id))!.name).toBe("Nia N")
  })

  it("only touch last_seen_at when it is stale", async () => {
    const db = await fresh()
    const users = createUserStore(db)
    const m = (await users.create(person("t@x.io"))).member
    await users.touch(m.id)
    const first = (await users.get(m.id))!.lastSeenAt
    expect(first).not.toBeNull()
    await new Promise((r) => setTimeout(r, 20))
    await users.touch(m.id)
    expect((await users.get(m.id))!.lastSeenAt).toBe(first)
  })
})

describe("identities", () => {
  it("are found by the provider's stable subject, keep the login for display and cannot be taken over", async () => {
    const users = createUserStore(await fresh())
    const a = (await users.create(person("a@x.io"))).member
    const b = (await users.create(person("b@x.io"))).member
    await users.identities.link("github", "4242", a.id, "old-login")
    expect((await users.byIdentity("github", "4242"))?.id).toBe(a.id)
    await users.identities.verified("github", "4242", "new-login") // the person renamed themselves: still the same account
    expect((await users.identities.list(a.id))[0]).toMatchObject({ subject: "4242", login: "new-login" })
    expect((await users.byIdentity("github", "4242"))?.id).toBe(a.id)
    await expect(users.identities.link("github", "4242", b.id, "someone")).rejects.toThrow(/already linked/)
    expect(await users.identities.unlink("github", a.id)).toBe(true)
    expect(await users.byIdentity("github", "4242")).toBeNull()
  })
})

describe("invitations", () => {
  it("a refusal is recognised across two copies of the class", () => {
    expect(Object.assign(new Error("no"), { name: "UserError" }) instanceof UserError).toBe(true)
    expect(new Error("no") instanceof UserError).toBe(false)
  })

  it("are used once, expire, and can be revoked; only the hash is stored", async () => {
    const db = await fresh()
    const users = createUserStore(db)
    const { invite, secret } = await users.invites.create(breakGlassActor(), { role: "editor", email: "new@x.io" })
    expect((await db.query<{ hash: string }>("select hash from invites")).rows[0]!.hash).not.toContain(secret)
    expect(await users.invites.peek(secret)).toMatchObject({ role: "editor", email: "new@x.io" })
    expect((await users.invites.consume(secret))?.id).toBe(invite.id)
    expect(await users.invites.consume(secret)).toBeNull()
    const b = await users.invites.create(breakGlassActor(), { role: "viewer" })
    expect(await users.invites.revoke(b.invite.id)).toBe(true)
    expect(await users.invites.consume(b.secret)).toBeNull()
    const c = await users.invites.create(breakGlassActor(), { role: "viewer" })
    await db.query("update invites set expires_at = now() - interval '1 minute' where id = $1", [c.invite.id])
    expect(await users.invites.peek(c.secret)).toBeNull()
    expect(await users.invites.list()).toHaveLength(0)
  })

  it("are refused for an email that already has an account", async () => {
    const users = createUserStore(await fresh())
    await users.create({ email: "jan@x.io", name: "Jan", role: "viewer" })
    await expect(users.invites.create(breakGlassActor(), { role: "owner", email: "JAN@x.io" })).rejects.toThrow(/already has an account/)
  })

  it("never carry a role above the one who creates them", async () => {
    const users = createUserStore(await fresh())
    const admin = (await users.create(person("admin@x.io", "admin"))).member
    await expect(users.invites.create(asMember(admin), { role: "owner" })).rejects.toThrow(/owner/)
    expect((await users.invites.create(asMember(admin), { role: "admin" })).invite.role).toBe("admin")
  })

  it("a password reset belongs to a person and may not target someone above the one who makes it", async () => {
    const users = createUserStore(await fresh())
    const admin = (await users.create(person("admin@x.io", "admin"))).member
    const owner = (await users.create(person("owner@x.io", "owner"))).member
    const editor = (await users.create(person("e@x.io", "editor"))).member
    await expect(users.invites.create(asMember(admin), { kind: "reset", userId: owner.id })).rejects.toThrow(/cannot reset/)
    const r = await users.invites.create(asMember(admin), { kind: "reset", userId: editor.id })
    expect(r.invite).toMatchObject({ kind: "reset", userId: editor.id, email: "e@x.io" })
  })
})

describe("audit", () => {
  it("records events newest first and prunes the old ones; the instance password has a fixed id", async () => {
    const db = await fresh()
    const users = createUserStore(db)
    await users.audit.record({ actorId: BREAK_GLASS_ID, action: "user.role", target: "x", data: { from: "viewer", to: "editor" } })
    await users.audit.record({ actorId: null, action: "view.save", target: "v1" })
    const list = await users.audit.list()
    expect(list.map((e) => e.action)).toEqual(["view.save", "user.role"])
    expect(list[1]).toMatchObject({ actorId: BREAK_GLASS_ID, data: { to: "editor" } })
    await db.query("update audit_events set at = now() - interval '100 days' where action = 'user.role'")
    expect(await users.audit.prune(90)).toBe(1)
    expect(await users.audit.list()).toHaveLength(1)
  })
})

describe("tokens of people", () => {
  it("act as their owner: stop when the owner is disabled, report the role, and are limited to a person's own list", async () => {
    const db = await fresh()
    const users = createUserStore(db)
    const tokens = createTokenStore(db)
    const m = (await users.create(person("t@x.io", "editor"))).member
    const { token, secret } = await tokens.create("laptop-cli", ["read", "views:write"], { userId: m.id })
    expect(token).toMatchObject({ userId: m.id, idleTtlDays: DEFAULT_TOKEN_IDLE_DAYS })
    expect(await tokens.check(secret)).toMatchObject({ ok: true, role: "editor" })
    await users.setRole(breakGlassActor(), m.id, "viewer")
    expect(await tokens.check(secret)).toMatchObject({ ok: true, role: "viewer" })
    expect((await tokens.list({ userId: m.id })).map((t) => t.id)).toEqual([token.id])
    expect(await tokens.list({ userId: BREAK_GLASS_ID })).toHaveLength(0)
    expect(await tokens.revoke(token.id, BREAK_GLASS_ID)).toBe(false) // not theirs
    await users.setDisabled(breakGlassActor(), m.id, true)
    expect(await tokens.check(secret)).toEqual({ ok: false, reason: "owner-disabled" })
    expect(await tokens.verify(secret)).toBeNull()
  })

  it("a token without an owner is the instance password's: it still works and has no role", async () => {
    const tokens = createTokenStore(await fresh())
    const { secret } = await tokens.create("old", ["read"])
    expect(await tokens.check(secret)).toMatchObject({ ok: true, role: null, token: { userId: null } })
  })

  it("stop after the days they sit unused, unless made to last", async () => {
    const db = await fresh()
    const tokens = createTokenStore(db)
    const idle = await tokens.create("idle", ["read"])
    const forever = await tokens.create("forever", ["read"], { idleTtlDays: null })
    await db.query("update api_tokens set last_used_at = now() - interval '91 days', created_at = now() - interval '200 days'")
    expect(await tokens.check(idle.secret)).toEqual({ ok: false, reason: "idle" })
    expect((await tokens.check(forever.secret)).ok).toBe(true)
    const day = await tokens.create("fresh", ["read"])
    expect((await tokens.check(day.secret)).ok).toBe(true)
  })

  it("write last_used_at at most once a minute", async () => {
    const db = await fresh()
    const tokens = createTokenStore(db)
    const { secret, token } = await tokens.create("t", ["read"])
    await tokens.verify(secret)
    const first = (await tokens.list())[0]!.lastUsedAt
    expect(first).not.toBeNull()
    await new Promise((r) => setTimeout(r, 20))
    await tokens.verify(secret)
    expect((await tokens.list()).find((t) => t.id === token.id)!.lastUsedAt).toBe(first)
  })
})

describe("view authors", () => {
  it("keep who created a view and who changed it last, beside the view", async () => {
    const { createPostgresStore } = await import("./store")
    const { createMemoryStore } = await import("@bodash/core/server")
    const db = await fresh()
    const users = createUserStore(db)
    const a = (await users.create(person("a@x.io", "editor"))).member
    const b = (await users.create(person("b@x.io", "editor"))).member
    const store = createPostgresStore(db, { connections: createMemoryStore().connections })
    const view = { id: "v1", title: "V", widgets: [] }
    await store.views.create(view, a.id)
    await store.views.save({ ...view, title: "V2" }, b.id)
    expect((await store.views.authors()).v1).toEqual({ createdBy: a.id, updatedBy: b.id })
    await store.views.save({ ...view, title: "V3" }) // no actor known: the last editor stays
    expect((await store.views.authors()).v1).toEqual({ createdBy: a.id, updatedBy: b.id })
    await store.views.save({ id: "v2", title: "other", widgets: [] }, BREAK_GLASS_ID)
    expect((await store.views.authors()).v2).toEqual({ createdBy: BREAK_GLASS_ID, updatedBy: BREAK_GLASS_ID })
    await store.views.create({ id: "v3", title: "x", widgets: [] }, "not-a-uuid")
    expect((await store.views.authors()).v3).toEqual({ createdBy: null, updatedBy: null })
    // a person who is removed: the view stays, its author is just unknown to the page
    expect((await store.views.list()).length).toBe(3)
  })
})
