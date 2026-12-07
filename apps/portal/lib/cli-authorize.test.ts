import { describe, expect, it } from "vitest"
import { cliCallback, parseCliAuthorize, sameOrigin } from "./cli-authorize"

const q = (o: Record<string, string>) => new URLSearchParams(o)
const state = "a".repeat(43)

describe("cli authorize", () => {
  it("takes a loopback port, a state and a tidy name", () => {
    expect(parseCliAuthorize(q({ port: "51234", state, name: "ania's laptop" }))).toEqual({ port: 51234, state, name: "ania-s-laptop" })
    expect(parseCliAuthorize(q({ port: "51234", state }))).toMatchObject({ name: "cli" })
  })
  it("refuses a privileged or odd port and a short or odd state", () => {
    for (const port of ["80", "0", "70000", "3000.5", "", "http://evil"]) expect(parseCliAuthorize(q({ port, state }))).toHaveProperty("error")
    for (const s of ["short", "a".repeat(200), `${"a".repeat(20)}/x`]) expect(parseCliAuthorize(q({ port: "51234", state: s }))).toHaveProperty("error")
  })
  it("answers only to 127.0.0.1 on the CLI's port", () => {
    const r = { port: 51234, state, name: "x" }
    expect(cliCallback(r, { token: "bdsh_t" })).toBe(`http://127.0.0.1:51234/callback?state=${state}&token=bdsh_t`)
    expect(cliCallback(r, { error: "denied" })).toBe(`http://127.0.0.1:51234/callback?state=${state}&error=denied`)
    expect(cliCallback(r, { open: true })).toBe(`http://127.0.0.1:51234/callback?state=${state}&open=1`)
  })
  it("accepts a form only from its own origin", () => {
    expect(sameOrigin("http://localhost:3000", "http://localhost:3000/cli/authorize")).toBe(true)
    expect(sameOrigin("https://evil.example", "http://localhost:3000/cli/authorize")).toBe(false)
    expect(sameOrigin(null, "http://localhost:3000/cli/authorize")).toBe(false)
    expect(sameOrigin("https://dash.example.com", "http://0.0.0.0:3000/cli/authorize", "dash.example.com", "https")).toBe(true)
  })
})
