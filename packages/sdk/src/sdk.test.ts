import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import * as sdk from "./index"
import { SDK_VERSION, sdkSatisfies } from "./version"

describe("the public surface", () => {
  it("is frozen: a change here is a semver decision (minor for additions, major for removals)", () => {
    expect(Object.keys(sdk).sort()).toEqual(
      [
        "ENTITY_KINDS", "MAX_PAGES", "QueryBudgetError", "SDK_VERSION", "connectorCapabilities", "defineBlock", "defineConnector",
        "isQueryBudgetError", "perValue", "readCapability", "sdkSatisfies", "toFetchResult",
      ].sort(),
    )
  })

  it("matches the package version", () => {
    expect(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version).toBe(SDK_VERSION)
  })

  it("defines a connector", () => {
    const c = sdk.defineConnector({
      manifest: { id: "acme.demo", name: "Demo", description: "d", credentials: [], detect: {}, resources: [] },
      fetch: async () => [],
    })
    expect(c.manifest.id).toBe("acme.demo")
  })
})

describe("sdkSatisfies", () => {
  it.each([
    ["^1", "1.4.2", true], ["^1", "2.0.0", false], ["^1", "0.9.0", false],
    ["^1.2", "1.2.0", true], ["^1.2", "1.1.9", false], ["^1.2.3", "1.2.3", true], ["^1.2.3", "1.2.2", false],
    ["^0.2.3", "0.2.9", true], ["^0.2.3", "0.3.0", false], ["^0.0.3", "0.0.3", true], ["^0.0.3", "0.0.4", false],
    ["~1.2", "1.2.9", true], ["~1.2", "1.3.0", false], ["~1.2.3", "1.2.2", false], ["~1", "1.9.9", true],
    ["1", "1.5.0", true], ["1.x", "1.0.0", true], ["1.2", "1.2.7", true], ["1.2", "1.3.0", false], ["1.2.3", "1.2.3", true], ["1.2.3", "1.2.4", false],
    [">=1.2.3", "2.0.0", true], [">=1.2.3", "1.2.2", false], ["*", "9.9.9", true],
  ])("%s vs %s → %s", (range, version, ok) => expect(sdkSatisfies(range, version)).toBe(ok))

  it("uses the SDK's own version by default and rejects typos", () => {
    expect(sdkSatisfies("^1")).toBe(true)
    expect(() => sdkSatisfies("latest")).toThrow(/not a version range/)
    expect(() => sdkSatisfies("^1", "banana")).toThrow(/not a version/)
  })
})
