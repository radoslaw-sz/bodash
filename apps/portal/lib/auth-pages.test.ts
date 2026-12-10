import { describe, expect, it } from "vitest"
import { HEADERS, shell } from "./auth-pages"

describe("the sign-in pages", () => {
  it("let the browser name its origin on the form POST", () => {
    // `no-referrer` makes it send `Origin: null`, and nobody could sign in.
    expect(shell("Sign in", "").headers.get("referrer-policy")).toBe("same-origin")
    expect(HEADERS["referrer-policy"]).not.toBe("no-referrer")
  })
})
