import { describe, expect, it, vi } from "vitest"
import { authenticateWithProviders, registerAuthProvider, registeredAuthProviders } from "./extension-points"

const req = { method: "GET", pathname: "/api/views", headers: new Headers({ "x-sso": "jane" }) }

describe("auth providers", () => {
  it("are empty in the open-source build, so nobody is let in by them", async () => {
    expect(registeredAuthProviders()).toEqual([])
    expect(await authenticateWithProviders(req)).toBeNull()
  })

  it("let the first provider that recognises the request decide; a failing one never opens the door", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    registerAuthProvider({ id: "broken", authenticate: async () => { throw new Error("idp down") } })
    registerAuthProvider({ id: "sso", authenticate: async (r) => (r.headers.get("x-sso") ? { name: r.headers.get("x-sso")!, scopes: ["read"] } : null) })
    expect(await authenticateWithProviders(req)).toEqual({ name: "jane", scopes: ["read"] })
    expect(await authenticateWithProviders({ ...req, headers: new Headers() })).toBeNull()
    expect(() => registerAuthProvider({ id: "sso", authenticate: async () => null })).toThrow(/already registered/)
  })
})
