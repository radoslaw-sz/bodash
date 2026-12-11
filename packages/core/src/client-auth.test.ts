import { describe, expect, it } from "vitest"
import { unauthorizedMessage } from "./client"

describe("unauthorizedMessage", () => {
  const base = "http://localhost:3000"
  it("without a token: sign in once", () => {
    expect(unauthorizedMessage(base, undefined)).toContain("npx @bodash-app/cli login http://localhost:3000")
  })
  it("a token from the MCP entry: remove the entry, never paste a new token into it", () => {
    const m = unauthorizedMessage(base, "bdsh_x", "entry")
    expect(m).toContain("BODASH_TOKEN in this MCP server's entry")
    expect(m).toContain("claude mcp remove -s local bodash")
    expect(m).toContain("Do not paste a new token there")
    expect(m).not.toContain("bdsh_x")
  })
  it("a token from a project's .env, or from the login", () => {
    expect(unauthorizedMessage(base, "bdsh_x", "project")).toContain("project's .env")
    expect(unauthorizedMessage(base, "bdsh_x", "login")).toMatch(/Sign in again: .*login.*reconnect/)
  })

  it("says why when BoDash knows", () => {
    const disabled = "The account this token belongs to is disabled."
    expect(unauthorizedMessage(base, "bdsh_x", "login", disabled)).toBe(`BoDash rejected the token. ${disabled}`)
    expect(unauthorizedMessage(base, "bdsh_x", "entry", disabled)).toMatch(/is disabled\. It comes from BODASH_TOKEN/)
    expect(unauthorizedMessage(base, "bdsh_x", "login", "Invalid or revoked token")).toContain("invalid or revoked")
  })
})
