import path from "node:path"
import { describeConnectorSources } from "@bodash-app/sdk/testing"
import { describe, expect, it } from "vitest"
import connector from "../status"
import { fetchComponents } from "./live"

describe("acme.status", () => {
  // Every connector keeps the source rules: network only through ctx.http, BoDash only through @bodash-app/sdk.
  describeConnectorSources(path.dirname(import.meta.dirname))
  describeConnectorSources(import.meta.dirname)

  it("serves mock monitors without a connection", async () => {
    const rows = await connector.fetch("components", {}, { mode: "mock" } as never)
    expect(Array.isArray(rows) && rows.some((r) => r.kind === "monitor" && r.status === "degraded")).toBe(true)
  })

  it("maps a live page through ctx.http", async () => {
    const http = async () => Response.json({ components: [{ id: "a", name: "API", status: "major_outage", updated_at: "2026-01-01T00:00:00Z" }] })
    const rows = await fetchComponents("https://status.example.com/", http)
    expect(rows).toMatchObject([{ id: "a", name: "API", status: "down", url: "https://status.example.com" }])
  })
})
