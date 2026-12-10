import { describe, expect, it } from "vitest"
import { authConfig, BREAK_GLASS_ID, breakGlassMode, breakGlassVersion, canAssignRole, countsAsSeat, effectiveScopes, generateInvite, generateToken, hashPassword, hashToken, looksLikeInvite, looksLikeToken, parseScopes, passwordNeedsRehash, readSession, requiredScope, ROLES, ROLE_SCOPES, scopeAllows, signLoginTicket, signSession, verifyLoginTicket, verifyPassword, verifySession, LOGIN_TICKET_TTL_MS, type Role } from "./auth"

const prod = { NODE_ENV: "production" } as NodeJS.ProcessEnv

describe("authConfig", () => {
  it("is on in production and refuses to start without a password or secret", () => {
    expect(() => authConfig(prod)).toThrow(/BODASH_ADMIN_PASSWORD and BODASH_AUTH_SECRET/)
    expect(() => authConfig({ ...prod, BODASH_ADMIN_PASSWORD: "x", BODASH_AUTH_SECRET: "short" })).toThrow(/32 characters/)
    expect(authConfig({ ...prod, BODASH_ADMIN_PASSWORD: "x", BODASH_AUTH_SECRET: "s".repeat(32) }).enabled).toBe(true)
  })
  it("is off only explicitly, in dev or in the demo", () => {
    expect(authConfig({ ...prod, BODASH_AUTH: "disabled" }).enabled).toBe(false)
    expect(authConfig({ ...prod, BODASH_DEMO: "1" }).enabled).toBe(false)
    expect(authConfig({ NODE_ENV: "development" } as NodeJS.ProcessEnv).enabled).toBe(false)
  })
})

describe("sessions", () => {
  it("verify, expire and reject tampering", () => {
    const s = signSession("k".repeat(32), { u: "user-1", v: "1" }, 1000)
    expect(verifySession("k".repeat(32), s, 2000)).toBe(true)
    expect(verifySession("k".repeat(32), s, 1000 + 8 * 24 * 3600 * 1000)).toBe(false)
    expect(verifySession("o".repeat(32), s, 2000)).toBe(false)
    expect(verifySession("k".repeat(32), s.replace(/.$/, "x"), 2000)).toBe(false)
    expect(verifySession("k".repeat(32), undefined)).toBe(false)
  })
})

describe("login tickets", () => {
  const secret = "s".repeat(32)
  it("verify once signed, until they expire", () => {
    const now = Date.now()
    const t = signLoginTicket(secret, now)
    expect(verifyLoginTicket(secret, t, now)?.jti).toBeTruthy()
    expect(verifyLoginTicket(secret, t, now + LOGIN_TICKET_TTL_MS + 1)).toBeUndefined()
    expect(verifyLoginTicket("x".repeat(32), t, now)).toBeUndefined()
    expect(signLoginTicket(secret, now)).not.toBe(t)
    expect(verifyLoginTicket(secret, `${t}x`, now)).toBeUndefined()
    expect(verifyLoginTicket(secret, "", now)).toBeUndefined()
  })
  it("are never a session cookie, and a cookie is never a ticket", () => {
    expect(verifySession(secret, signLoginTicket(secret))).toBe(false)
    expect(verifyLoginTicket(secret, signSession(secret, { u: "user-1", v: "1" }))).toBeUndefined()
  })
})

describe("tokens and scopes", () => {
  it("generate recognizable, hashable tokens", () => {
    const t = generateToken()
    expect(looksLikeToken(t)).toBe(true)
    expect(hashToken(t)).toHaveLength(64)
    expect(looksLikeToken("Bearer nope")).toBe(false)
  })
  it("map requests to scopes", () => {
    expect(requiredScope("GET", "/api/views")).toBe("read")
    expect(requiredScope("POST", "/api/views")).toBe("views:write")
    expect(requiredScope("PUT", "/api/dashboard")).toBe("views:write")
    expect(requiredScope("GET", "/api/data/github/commits")).toBe("data:read")
    expect(requiredScope("POST", "/api/scan")).toBe("scan:write")
    expect(requiredScope("POST", "/api/something-else")).toBe("admin")
    expect(requiredScope("GET", "/api/tokens/status")).toBe("admin")
  })
  it("let admin do everything and parse lists", () => {
    expect(scopeAllows(["admin"], "views:write")).toBe(true)
    expect(scopeAllows(["read"], "views:write")).toBe(false)
    expect(parseScopes("read,views:write data:read")).toEqual(["read", "views:write", "data:read"])
    expect(() => parseScopes("root")).toThrow(/Unknown scope/)
  })
})

describe("sessions with accounts", () => {
  const secret = "k".repeat(32)
  it("carry who they belong to and the version that can end them", () => {
    const s = signSession(secret, { u: "user-1", v: "3" }, 1000)
    expect(readSession(secret, s, 2000)).toMatchObject({ u: "user-1", v: "3" })
    expect(readSession(secret, s, 1000 + 8 * 24 * 3600 * 1000)).toBeNull()
    expect(readSession(secret, s.replace(/.$/, "x"), 2000)).toBeNull()
  })
  it("a cookie that names nobody (from before accounts) is not a session", () => {
    const legacy = signSession(secret, {} as never)
    expect(readSession(secret, legacy)).toBeNull()
    expect(verifySession(secret, legacy)).toBe(false)
  })
  it("the instance password's version follows the password", () => {
    expect(breakGlassVersion(secret, "old")).not.toBe(breakGlassVersion(secret, "new"))
    expect(breakGlassVersion(secret, "old")).toBe(breakGlassVersion(secret, "old"))
    expect(breakGlassVersion(secret, "old")).not.toBe(breakGlassVersion("o".repeat(32), "old"))
  })
  it("reads the break-glass mode from the environment", () => {
    expect(breakGlassMode({} as NodeJS.ProcessEnv)).toBe("form")
    expect(breakGlassMode({ BODASH_BREAK_GLASS: "cli-only" } as NodeJS.ProcessEnv)).toBe("cli-only")
    expect(breakGlassMode({ BODASH_BREAK_GLASS: "off" } as NodeJS.ProcessEnv)).toBe("off")
    expect(() => breakGlassMode({ BODASH_BREAK_GLASS: "yes" } as NodeJS.ProcessEnv)).toThrow(/form, cli-only or off/)
    expect(BREAK_GLASS_ID).toMatch(/^[0-9a-f-]{36}$/)
  })
})

describe("roles", () => {
  it("are cumulative: every role holds the scopes of the ones below it", () => {
    for (let i = 1; i < ROLES.length; i++) for (const s of ROLE_SCOPES[ROLES[i - 1]!]) expect(ROLE_SCOPES[ROLES[i]!]).toContain(s)
    expect(ROLE_SCOPES.admin).toContain("views:write")
    expect(ROLE_SCOPES.viewer).not.toContain("views:write")
  })
  it("agree with what each request needs", () => {
    const can = (role: Role, method: string, path: string) => scopeAllows(ROLE_SCOPES[role], requiredScope(method, path))
    expect(can("viewer", "GET", "/api/views")).toBe(true)
    expect(can("viewer", "GET", "/api/data/github/commits")).toBe(true)
    expect(can("viewer", "POST", "/api/views")).toBe(false)
    expect(can("editor", "POST", "/api/views")).toBe(true)
    expect(can("editor", "POST", "/api/scan")).toBe(true)
    expect(can("editor", "GET", "/api/tokens/status")).toBe(false)
    expect(can("admin", "GET", "/api/tokens/status")).toBe(true)
  })
  it("limit a token to its owner's role", () => {
    expect(effectiveScopes("viewer", ["admin"])).toEqual(["read", "data:read"])
    expect(effectiveScopes("viewer", ["read", "views:write"])).toEqual(["read"])
    expect(effectiveScopes("editor", ["read", "views:write", "scan:write", "data:read"])).toEqual(["read", "data:read", "views:write", "scan:write"])
    expect(effectiveScopes("admin", ["admin"])).toContain("admin")
  })
  it("count editors and above as seats", () => {
    expect([countsAsSeat("viewer"), countsAsSeat("editor"), countsAsSeat("admin"), countsAsSeat("owner")]).toEqual([false, true, true, true])
  })
})

describe("canAssignRole", () => {
  it("lets nobody give a role above their own, and only an owner gives owner", () => {
    expect(canAssignRole("admin", undefined, "owner")).toMatchObject({ ok: false })
    expect(canAssignRole("editor", undefined, "admin")).toMatchObject({ ok: false })
    expect(canAssignRole("viewer", undefined, "viewer")).toEqual({ ok: true })
    expect(canAssignRole("admin", undefined, "admin")).toEqual({ ok: true })
    expect(canAssignRole("owner", undefined, "owner")).toEqual({ ok: true })
    expect(canAssignRole("break-glass", undefined, "owner")).toEqual({ ok: true })
  })
  it("changes the role of someone below, never of an equal or above (an owner may change an owner)", () => {
    expect(canAssignRole("admin", "editor", "viewer")).toEqual({ ok: true })
    expect(canAssignRole("admin", "admin", "viewer")).toMatchObject({ ok: false })
    expect(canAssignRole("admin", "owner", "viewer")).toMatchObject({ ok: false })
    expect(canAssignRole("owner", "owner", "admin")).toEqual({ ok: true })
    expect(canAssignRole("break-glass", "owner", "viewer")).toEqual({ ok: true })
  })
})

describe("passwords", () => {
  it("verify, and keep their parameters in the hash", async () => {
    const h = await hashPassword("correct horse battery")
    expect(h).toMatch(/^scrypt\$65536\$8\$1\$/)
    expect(await verifyPassword("correct horse battery", h)).toBe(true)
    expect(await verifyPassword("wrong horse battery", h)).toBe(false)
    expect(passwordNeedsRehash(h)).toBe(false)
    expect(passwordNeedsRehash("scrypt$1024$8$1$a$b")).toBe(true)
  })
  it("never accept a malformed or absurd hash", async () => {
    expect(await verifyPassword("x", null)).toBe(false)
    expect(await verifyPassword("x", "plain")).toBe(false)
    expect(await verifyPassword("x", "scrypt$99999999999$8$1$YQ$YQ")).toBe(false)
  })
})

describe("invites", () => {
  it("are recognizable and hashable like tokens", () => {
    const i = generateInvite()
    expect(looksLikeInvite(i)).toBe(true)
    expect(looksLikeInvite(generateToken())).toBe(false)
    expect(hashToken(i)).toHaveLength(64)
  })
})
