import { describe, expect, it } from "vitest"
import { builtWithFits } from "./sdk-version"

describe("builtWithFits", () => {
  it("accepts a bundle built with this SDK or an older one of the same major", () => {
    expect(builtWithFits("1.1.0", "1.2.0")).toBe(true)
    expect(builtWithFits("1.2.0", "1.2.0")).toBe(true)
  })

  it("refuses a newer SDK, another major and a malformed version, with a reason", () => {
    expect(builtWithFits("1.3.0", "1.2.0")).toMatch(/newer/)
    expect(builtWithFits("0.9.0", "1.2.0")).toMatch(/another major/)
    expect(builtWithFits("2.0.0", "1.2.0")).toMatch(/another major/)
    expect(builtWithFits("latest", "1.2.0")).toMatch(/not a version/)
  })
})
