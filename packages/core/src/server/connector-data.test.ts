import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { defineConnector } from "../connector"
import { checkConnectorData, jsonSubset, replayHttp, scanRecordingSecrets, type Recording } from "./connector-data"

const made: string[] = []
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true })
})
const dirWith = (recordings: Record<string, unknown>) => {
  const dir = mkdtempSync(path.join(tmpdir(), "bodash-rec-"))
  made.push(dir)
  mkdirSync(path.join(dir, "recordings"))
  for (const [f, v] of Object.entries(recordings)) writeFileSync(path.join(dir, "recordings", f), typeof v === "string" ? v : JSON.stringify(v))
  return dir
}

describe("replayHttp", () => {
  it("tells apart calls to the same URL by header and body, and serves pages in order", async () => {
    const rec: Recording = {
      responses: [
        { method: "POST", url: "https://ecs.eu-west-1.amazonaws.com/", match: { headers: { "X-Amz-Target": "AmazonEC2ContainerServiceV20141113.ListClusters" } }, body: { clusterArns: ["a"] } },
        { method: "POST", url: "https://ecs.eu-west-1.amazonaws.com/", match: { headers: { "x-amz-target": "AmazonEC2ContainerServiceV20141113.ListServices" } }, body: { serviceArns: ["s1"], nextToken: "t" } },
        { method: "POST", url: "https://ecs.eu-west-1.amazonaws.com/", match: { headers: { "x-amz-target": "AmazonEC2ContainerServiceV20141113.ListServices" }, body: { nextToken: "t" } }, body: { serviceArns: ["s2"] } },
      ],
    }
    const { http, unused } = replayHttp(rec)
    const call = (target: string, body: unknown = {}) =>
      http("https://ecs.eu-west-1.amazonaws.com/", { method: "POST", headers: { "X-Amz-Target": `AmazonEC2ContainerServiceV20141113.${target}` }, body: JSON.stringify(body) }).then((r) => r.json())
    expect(await call("ListServices", { cluster: "a" })).toEqual({ serviceArns: ["s1"], nextToken: "t" })
    expect(await call("ListServices", { cluster: "a", nextToken: "t" })).toEqual({ serviceArns: ["s2"] })
    expect(await call("ListClusters")).toEqual({ clusterArns: ["a"] })
    expect(unused()).toEqual([])
    await expect(call("ListServices", { cluster: "a" })).rejects.toThrow(/no recorded response for POST https:\/\/ecs\.eu-west-1\.amazonaws\.com\/ \(X-Amz-Target: .*ListServices\)/)
  })

  it("serves several responses for one request in order, then fails instead of repeating", async () => {
    const page = (n: number) => ({ url: "https://api.x.dev/items?limit=2&page=1", body: { n } })
    const { http, unused } = replayHttp({ responses: [page(1), page(2), { url: "https://api.x.dev/other", body: {} }] })
    const get = () => http("https://api.x.dev/items?page=1&limit=2").then((r) => r.json())
    expect(await get()).toEqual({ n: 1 })
    expect(await get()).toEqual({ n: 2 })
    await expect(get()).rejects.toThrow(/every matching response was used already/)
    expect(unused().map((r) => r.url)).toEqual(["https://api.x.dev/other"])
    await expect(http("https://api.x.dev/items?page=2&limit=2")).rejects.toThrow(/closest recorded: GET https:\/\/api\.x\.dev\/items\?limit=2&page=1/)
  })

  it("matches a JSON body as a subset", () => {
    expect(jsonSubset({ query: "q", variables: { a: 1 } }, { query: "q", variables: { a: 1, b: 2 }, extra: true })).toBe(true)
    expect(jsonSubset({ variables: { a: 2 } }, { variables: { a: 1 } })).toBe(false)
    expect(jsonSubset({ list: [1] }, { list: [1, 2] })).toBe(false)
  })
})

describe("checkConnectorData", () => {
  const connector = (map: (e: { id: string; created: number }) => Record<string, unknown>) =>
    defineConnector({
      manifest: { id: "x", name: "X", description: "", credentials: [], detect: {}, resources: [{ id: "deploys", title: "", description: "", entity: "deployment" }] },
      fetch: async (_r, _p, ctx) => {
        if (ctx.mode === "mock") return []
        const body = (await (await ctx.http!("https://api.x.dev/deploys")).json()) as { items: { id: string; created: number }[] }
        return body.items.map(map) as never
      },
    })
  const recording = { responses: [{ url: "https://api.x.dev/deploys", body: { items: [{ id: "d1", created: 1764583200 }] } }] }
  const good = (e: { id: string; created: number }) => ({ kind: "deployment", id: e.id, provider: "x", project: "web", environment: "production", status: "ready", createdAt: new Date(e.created * 1000).toISOString(), refs: [] })

  it("runs the live fetch over the recording and checks it strictly", async () => {
    expect(await checkConnectorData(connector(good), dirWith({ "deploys.json": recording }))).toEqual({ errors: [], warnings: [] })
    const bad = await checkConnectorData(connector((e) => ({ ...good(e), createdAt: e.created })), dirWith({ "deploys.json": recording }))
    expect(bad.errors).toEqual([expect.stringMatching(/^connector "x" resource "deploys" \(recording\): record 0 \(id "d1"\): field "createdAt" must be an ISO 8601 date/)])
  })

  it("needs a recording per resource", async () => {
    expect((await checkConnectorData(connector(good), dirWith({}))).errors).toEqual([expect.stringMatching(/no recording: add recordings\/deploys\.json/)])
    expect((await checkConnectorData(connector(good), dirWith({ "deploys.json": "{" }))).errors).toEqual([expect.stringMatching(/not valid JSON/)])
  })
})

describe("checkConnectorData: a kind another connector of the extension declares", () => {
  const email = { kind: "acme.email", title: "Email", description: "One email", timeField: "sentAt", fields: [{ name: "sentAt", type: "date" as const }] }
  const owner = defineConnector({ manifest: { id: "acme.resend", name: "R", description: "", credentials: [], detect: {}, entities: [email], resources: [] }, fetch: async () => [] })
  const user = defineConnector({
    manifest: { id: "acme.probe", name: "P", description: "", credentials: [], detect: {}, resources: [{ id: "emails", title: "", description: "", entity: "acme.email" }] },
    fetch: async (_r, _p, ctx) => (ctx.mode === "mock" ? [] : ((await (await ctx.http!("https://x.dev/e")).json()) as never)),
  })
  const rec = { "emails.json": { responses: [{ url: "https://x.dev/e", body: [{ kind: "acme.email", id: "1", provider: "p", sentAt: "2026-12-01T00:00:00Z" }] }] } }

  it("sees it with `alongside`, not without", async () => {
    expect((await checkConnectorData(user, dirWith(rec))).errors).toEqual([expect.stringMatching(/unknown entity kind "acme\.email"/)])
    expect(await checkConnectorData(user, dirWith(rec), { alongside: [owner] })).toEqual({ errors: [], warnings: [] })
  })
})

describe("scanRecordingSecrets", () => {
  it("warns about real-looking emails and tokens, not placeholders", () => {
    const dir = dirWith({
      "emails.json": {
        credentials: { apiKey: "re_123456789_abcdefghijklmnop" },
        responses: [{ url: "https://api.resend.com/emails", body: { to: ["user@example.com", "jan@firma.pl"], from: "x@mail.example.org" } }],
      },
    })
    expect(scanRecordingSecrets(dir)).toEqual([
      "recordings/emails.json: credentials.apiKey — looks like a secret (Resend API key); replace it with a fake value",
      "recordings/emails.json: responses[0].body.to[1] — looks like a real email address (jan@firma.pl); use @example.com",
    ])
  })
})
