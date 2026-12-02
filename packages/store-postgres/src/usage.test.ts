import { PGlite } from "@electric-sql/pglite"
import { createKeyring } from "@bodash/core/server"
import { randomBytes } from "node:crypto"
import { afterAll, describe, expect, it } from "vitest"
import { pgliteDb, type Db } from "./db"
import { createPostgresStore } from "./store"
import { collectUsage, instanceId, sendPing, telemetryEnabled } from "./usage"

const opened: Db[] = []
afterAll(async () => void (await Promise.all(opened.map((d) => d.close()))))

describe("usage ping", () => {
  it("counts only, with a stable random id and no custom integration names", async () => {
    const db = pgliteDb(await PGlite.create())
    opened.push(db)
    const store = createPostgresStore(db, { keyring: createKeyring(randomBytes(32).toString("base64")) })
    await store.views.save({ id: "v1", title: "Secret project name", widgets: [] })
    await store.connections.save({ id: "github:work", connector: "github", credentials: { token: "t" } })
    await store.connections.save({ id: "github:oss", connector: "github", credentials: { token: "t" } })
    await store.connections.save({ id: "acme.jira:main", connector: "acme.jira", credentials: { token: "t" } })

    const ping = await collectUsage(db, { version: "1.2.3", apiVersion: 1 })
    expect(ping).toMatchObject({ version: "1.2.3", apiVersion: 1, repositories: 0, views: 1, connections: { github: 2 } })
    expect(ping.instanceId).toMatch(/^[0-9a-f-]{36}$/)
    expect(await instanceId(db)).toBe(ping.instanceId)
    const text = JSON.stringify(ping)
    expect(text).not.toContain("Secret project name")
    expect(text).not.toContain("acme")
    expect(text).not.toContain("token")
  })
})

describe("telemetry switch", () => {
  it("is off unless BODASH_TELEMETRY is exactly 1", () => {
    expect(telemetryEnabled({})).toBe(false)
    expect(telemetryEnabled({ BODASH_TELEMETRY: "0" })).toBe(false)
    expect(telemetryEnabled({ BODASH_TELEMETRY: "true" })).toBe(false)
    expect(telemetryEnabled({ BODASH_TELEMETRY: "1" })).toBe(true)
  })

  it("posts the ping once and swallows failures", async () => {
    const calls: { url: string; body: string }[] = []
    const ok = (async (url: string, init: RequestInit) => (calls.push({ url, body: String(init.body) }), new Response(null, { status: 204 }))) as unknown as typeof fetch
    const ping = { instanceId: "i", version: "1", apiVersion: 1, repositories: 0, views: 0, connections: {} }
    expect(await sendPing(ping, "https://t.example/ping", ok)).toBe(true)
    expect(JSON.parse(calls[0]!.body)).toEqual(ping)
    expect(await sendPing(ping, "https://t.example/ping", (async () => { throw new Error("offline") }) as unknown as typeof fetch)).toBe(false)
  })
})
