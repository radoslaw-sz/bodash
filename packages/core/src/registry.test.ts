import { describe, expect, it } from "vitest"
import { Registry } from "./registry"

const item = (id: string, renamedFrom?: string[]) => ({ manifest: { id, renamedFrom } })

describe("Registry namespaces", () => {
  it("keeps built-in ids free of dots and external ones inside their namespace", () => {
    const r = new Registry<ReturnType<typeof item>>("connector")
    expect(() => r.register(item("acme.jira"))).toThrow(/no namespace/)
    r.register(item("github"))
    expect(() => r.registerExternal("acme", item("jira"))).toThrow(/must be named "acme\.<name>"/)
    expect(() => r.registerExternal("acme", item("other.jira"))).toThrow(/must be named/)
    expect(() => r.registerExternal("Acme!", item("Acme!.x"))).toThrow(/Invalid namespace/)
    r.registerExternal("acme", item("acme.jira"))
    expect(r.list().map((i) => i.manifest.id)).toEqual(["github", "acme.jira"])
  })

  it("never lets an external id shadow a built-in one", () => {
    const r = new Registry<ReturnType<typeof item>>("block").register(item("table"))
    expect(() => r.registerExternal("table", item("table.x"))).not.toThrow() // a namespace may equal a built-in name…
    expect(r.get("table")).toBeDefined()
    expect(r.get("table.x")).toBeDefined() // …but the ids are different entries
    expect(() => r.register(item("table"))).toThrow(/already registered/)
  })
})

describe("Registry aliases", () => {
  it("resolves an old id to the renamed plugin", () => {
    const r = new Registry<ReturnType<typeof item>>("connector").register(item("gitlab", ["gl"]))
    expect(r.get("gl")?.manifest.id).toBe("gitlab")
    expect(r.require("gl").manifest.id).toBe("gitlab")
    expect(r.canonical("gl")).toBe("gitlab")
    expect(r.canonical("other")).toBe("other")
    expect(r.aliases()).toEqual({ gl: "gitlab" })
  })

  it("refuses an old id that is taken", () => {
    const r = new Registry<ReturnType<typeof item>>("connector").register(item("github"))
    expect(() => r.register(item("gitlab", ["github"]))).toThrow(/already taken/)
    expect(() => r.register(item("x", ["y"]), item("z", ["y"]))).toThrow(/already taken/)
  })
})
