import { describe, expect, it } from "vitest"
import { connectors } from "./plugins"

/**
 * A field that says where the credentials go (host, URL) must be `kind: "url"`: only then does editing a
 * saved connection refuse a new address without the secrets entered again (`mergeCredentials`), so a
 * stored token cannot be redirected to another server.
 */
const ADDRESS = /^(host|url|baseUrl|base_url|endpoint|server|instance|domain)$/i
const fields = connectors.list().flatMap((c) => c.manifest.credentials.map((f) => ({ connector: c.manifest.id, field: f })))

describe("connector credential fields", () => {
  it.each(fields.filter((f) => !f.field.secret && ADDRESS.test(f.field.key)).map((f) => [`${f.connector} › ${f.field.key}`, f.field] as const))(
    "%s is marked kind: \"url\"",
    (_, field) => {
      expect(field.kind).toBe("url")
    },
  )

  it("include address fields to check", () => {
    expect(fields.some((f) => f.field.kind === "url")).toBe(true)
  })
})
