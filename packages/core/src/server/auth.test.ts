import { describe, expect, it } from "vitest"
import { authConfig, generateToken, hashToken, looksLikeToken, parseScopes, requiredScope, scopeAllows, signSession, verifySession } from "./auth"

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
    const s = signSession("k".repeat(32), 1000)
    expect(verifySession("k".repeat(32), s, 2000)).toBe(true)
    expect(verifySession("k".repeat(32), s, 1000 + 8 * 24 * 3600 * 1000)).toBe(false)
    expect(verifySession("o".repeat(32), s, 2000)).toBe(false)
    expect(verifySession("k".repeat(32), s.replace(/.$/, "x"), 2000)).toBe(false)
    expect(verifySession("k".repeat(32), undefined)).toBe(false)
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
  })
  it("let admin do everything and parse lists", () => {
    expect(scopeAllows(["admin"], "views:write")).toBe(true)
    expect(scopeAllows(["read"], "views:write")).toBe(false)
    expect(parseScopes("read,views:write data:read")).toEqual(["read", "views:write", "data:read"])
    expect(() => parseScopes("root")).toThrow(/Unknown scope/)
  })
})
