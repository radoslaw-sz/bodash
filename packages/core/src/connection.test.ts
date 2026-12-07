import { describe, expect, it } from "vitest"
import { mergeCredentials } from "./connection"
import type { CredentialField } from "./connector"

const fields: CredentialField[] = [
  { key: "token", label: "Access token", secret: true, required: true },
  { key: "organization", label: "Organization", required: true },
  { key: "host", label: "GitLab URL", kind: "url" },
]
const saved = { token: "glpat-old", organization: "acme", host: "https://gitlab.acme.com" }

describe("mergeCredentials", () => {
  it("keep the stored secret when a field is left blank", () => {
    expect(mergeCredentials(fields, saved, { token: "", organization: "acme-2", host: "https://gitlab.acme.com" })).toEqual({ ...saved, organization: "acme-2" })
  })

  it("refuse an address change without the secrets entered again", () => {
    expect(() => mergeCredentials(fields, saved, { token: "", organization: "acme", host: "https://evil.example" })).toThrow(
      "Changing GitLab URL requires re-entering Access token.",
    )
    expect(() => mergeCredentials(fields, { token: "t", organization: "acme" }, { host: "https://evil.example" })).toThrow(/re-entering Access token/)
  })

  it("accept an address change with the secrets entered again", () => {
    expect(mergeCredentials(fields, saved, { token: "glpat-new", host: " https://gitlab.example.org " })).toEqual({ token: "glpat-new", organization: "acme", host: "https://gitlab.example.org" })
  })

  it("treat the same address (after trimming) as unchanged", () => {
    expect(mergeCredentials(fields, saved, { host: " https://gitlab.acme.com " })).toEqual(saved)
  })

  it("apply no address rule to a new connection", () => {
    expect(mergeCredentials(fields, undefined, { token: "t", organization: "acme", host: "https://gitlab.example.org" })).toEqual({ token: "t", organization: "acme", host: "https://gitlab.example.org" })
  })

  it("still require the required fields", () => {
    expect(() => mergeCredentials(fields, undefined, { organization: "acme" })).toThrow("Missing Access token")
  })
})
