import { describe, expect, it } from "vitest"
import { backWith, FLASH_COOKIE, readFlash } from "./flash"

describe("what a sign-in form says on the way back", () => {
  it("travels in a short-lived cookie, not in the address", () => {
    const res = backWith("/login", { error: "Wrong email or password.", email: "ala@x.io" }, "?next=%2F")
    expect(res.headers.get("location")).toBe("/login?next=%2F")
    const cookie = res.headers.get("set-cookie")!
    expect(cookie).toContain("HttpOnly")
    expect(readFlash(cookie.slice(FLASH_COOKIE.length + 1, cookie.indexOf(";")))).toEqual({ error: "Wrong email or password.", email: "ala@x.io" })
  })

  it("ignores anything else", () => {
    for (const v of [undefined, "", "nonsense", Buffer.from("{}").toString("base64url")]) expect(readFlash(v)).toBeUndefined()
  })
})
