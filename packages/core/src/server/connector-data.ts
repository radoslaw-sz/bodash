import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { toFetchResult, type Connector, type FetchContext } from "../connector"
import { checkRows } from "../entity-check"
import { entityKinds, type EntityKinds } from "../fields"
import { looksLikeSecret } from "../scan"

/**
 * A connector's data against its entity kinds, before it ships: its live
 * `fetch` runs against recorded raw API responses (`recordings/<resource>.json`)
 * — paging and mapping exactly as in production, through a replaying
 * `ctx.http` — and its mocks run too; both are checked strictly
 * (`checkRows`). Plain functions, no test runner: the tests use them through
 * `describeConnectorData`, `buildExtension` (`@bodash-app/sdk/build`) before
 * it bundles a BoDash project.
 */

export const RECORDINGS_DIR = "recordings"

/** One recorded response and the request it answers. */
export interface RecordedResponse {
  /** Default GET. */
  method?: string
  /** Absolute URL: host + path + query (query order does not matter). */
  url: string
  /** For calls the URL does not tell apart: headers (case-insensitive names) and a subset of the JSON body (AWS `X-Amz-Target`, GraphQL). */
  match?: { headers?: Record<string, string>; body?: unknown }
  /** Default 200. */
  status?: number
  headers?: Record<string, string>
  /** The raw response body: JSON, or a string as it was sent. */
  body?: unknown
}

/** What one resource's live fetch is replayed with. */
export interface Recording {
  params?: Record<string, string>
  /** Fake credentials — whatever the connector reads (a base URL field included). */
  credentials?: Record<string, string>
  hint?: FetchContext["hint"]
  range?: FetchContext["range"]
  /** Matched in order: several responses for one request are consumed one after another (pages). */
  responses: RecordedResponse[]
}

type Http = NonNullable<FetchContext["http"]>

const sortedQuery = (u: URL) => [...u.searchParams].map(([k, v]) => `${k}=${v}`).sort()
const sameRequest = (a: URL, b: URL) =>
  a.origin === b.origin && a.pathname.replace(/\/$/, "") === b.pathname.replace(/\/$/, "") && sortedQuery(a).join("&") === sortedQuery(b).join("&")

/** Does `actual` contain everything `expected` has (objects: subset of keys, recursively; arrays and scalars: equal)? */
export function jsonSubset(expected: unknown, actual: unknown): boolean {
  if (expected === null || typeof expected !== "object") return expected === actual
  if (Array.isArray(expected)) return Array.isArray(actual) && expected.length === actual.length && expected.every((v, i) => jsonSubset(v, actual[i]))
  if (!actual || typeof actual !== "object" || Array.isArray(actual)) return false
  return Object.entries(expected).every(([k, v]) => jsonSubset(v, (actual as Record<string, unknown>)[k]))
}

function bodyJson(body: RequestInit["body"]): unknown {
  if (typeof body !== "string") return undefined
  try {
    return JSON.parse(body)
  } catch {
    return undefined
  }
}

/**
 * A `ctx.http` that answers from a recording. A request matches a response on
 * method + URL and, when the response says so, headers and a JSON body
 * subset; each response answers once, in order. A request nothing answers
 * throws, naming it and the closest recorded URL — never the network.
 */
export function replayHttp(recording: Pick<Recording, "responses">): { http: Http; unused(): RecordedResponse[]; requests: string[] } {
  const used = new Set<number>()
  const requests: string[] = []
  const http: Http = async (input, init) => {
    const url = new URL(String(input))
    const method = (init?.method ?? "GET").toUpperCase()
    const headers = new Headers(init?.headers)
    const body = bodyJson(init?.body)
    requests.push(`${method} ${url}`)
    const i = recording.responses.findIndex((r, k) => {
      if (used.has(k) || (r.method ?? "GET").toUpperCase() !== method || !sameRequest(new URL(r.url), url)) return false
      for (const [name, value] of Object.entries(r.match?.headers ?? {})) if (headers.get(name) !== value) return false
      return r.match?.body === undefined || jsonSubset(r.match.body, body)
    })
    if (i < 0) {
      const target = headers.get("x-amz-target")
      const near = recording.responses.find((r) => new URL(r.url).pathname === url.pathname)
      throw new Error(
        `no recorded response for ${method} ${url}${target ? ` (X-Amz-Target: ${target})` : ""}${
          recording.responses.some((r, k) => used.has(k) && sameRequest(new URL(r.url), url)) ? " — every matching response was used already (one more page than recorded?)" : ""
        }${near ? `; closest recorded: ${(near.method ?? "GET").toUpperCase()} ${near.url}` : ""}`,
      )
    }
    used.add(i)
    const r = recording.responses[i]!
    const status = r.status ?? 200
    const text = r.body === undefined || status === 204 || status === 304 ? null : typeof r.body === "string" ? r.body : JSON.stringify(r.body)
    return new Response(text, { status, headers: { "content-type": "application/json", ...r.headers } })
  }
  return { http, unused: () => recording.responses.filter((_, k) => !used.has(k)), requests }
}

/** A `ctx.http` for mock mode: mocks never reach the network. */
const noNetwork: Http = async (input) => {
  throw new Error(`mock data must not reach the network (requested ${String(input)})`)
}

export interface ConnectorDataReport {
  errors: string[]
  warnings: string[]
}

export interface ConnectorDataOptions {
  /** Entity kinds to check against; default: built-in + the ones this connector (and `alongside`) declare. */
  kinds?: EntityKinds
  /** Other connectors of the same extension: a resource may use a kind one of them declares (`buildExtension` checks all connectors together). */
  alongside?: readonly Connector[]
  /** Errors kept per resource and source (the rest are counted). */
  maxErrors?: number
}

/** Reads `<dir>/recordings/<resource>.json`, or why it cannot. */
export function readRecording(dir: string, resource: string): Recording | string {
  const file = path.join(dir, RECORDINGS_DIR, `${resource}.json`)
  if (!existsSync(file)) return `no recording: add ${path.join(RECORDINGS_DIR, `${resource}.json`)} (raw API responses for its live fetch)`
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, "utf8"))
  } catch (e) {
    return `${RECORDINGS_DIR}/${resource}.json is not valid JSON: ${(e as Error).message}`
  }
  const rec = raw as Partial<Recording>
  if (!rec || !Array.isArray(rec.responses) || !rec.responses.every((r) => r && typeof r.url === "string" && URL.canParse(r.url)))
    return `${RECORDINGS_DIR}/${resource}.json: needs "responses": [{ "url": "<absolute URL>", "body": … }]`
  return rec as Recording
}

/**
 * Every resource of `connector`: its mocks and its live fetch over the
 * recording (one per resource, required), each record checked strictly against the
 * resource's entity kind. `dir` holds `recordings/`.
 */
export async function checkConnectorData(connector: Connector, dir: string, opts: ConnectorDataOptions = {}): Promise<ConnectorDataReport> {
  const kinds = opts.kinds ?? entityKinds([connector, ...(opts.alongside ?? [])])
  const max = opts.maxErrors ?? 10
  const errors: string[] = []
  const warnings: string[] = []
  const id = connector.manifest.id
  const keep = (at: string, list: string[]) => {
    errors.push(...list.slice(0, max).map((e) => `${at}: ${e}`))
    if (list.length > max) errors.push(`${at}: … ${list.length - max} more`)
  }

  for (const r of connector.manifest.resources) {
    const at = `connector "${id}" resource "${r.id}"`
    const kind = kinds.get(r.entity)
    if (!kind) {
      errors.push(`${at}: unknown entity kind "${r.entity}"`)
      continue
    }
    try {
      const mock = toFetchResult(await connector.fetch(r.id, {}, { mode: "mock", http: noNetwork }))
      keep(`${at} (mock)`, checkRows(mock.data, kind, "strict").errors)
    } catch (e) {
      errors.push(`${at} (mock): fetch failed — ${(e as Error).message}`)
    }
    const rec = readRecording(dir, r.id)
    if (typeof rec === "string") {
      errors.push(`${at}: ${rec}`)
      continue
    }
    const replay = replayHttp(rec)
    try {
      const live = toFetchResult(
        await connector.fetch(r.id, rec.params ?? {}, { mode: "live", credentials: rec.credentials ?? {}, connection: `${id}:default`, http: replay.http, hint: rec.hint, range: rec.range }),
      )
      if (!live.data.length) warnings.push(`${at} (recording): the live fetch returned no records — the recording checks no mapping`)
      keep(`${at} (recording)`, checkRows(live.data, kind, "strict").errors)
    } catch (e) {
      errors.push(`${at} (recording): live fetch failed — ${(e as Error).message}`)
    }
    for (const u of replay.unused()) warnings.push(`${at} (recording): response for ${(u.method ?? "GET").toUpperCase()} ${u.url} was never requested`)
  }
  return { errors, warnings }
}

const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g
const PLACEHOLDER_DOMAIN = /(^|\.)example\.(com|org|net)$/i
const EXTRA_TOKENS: [RegExp, string][] = [
  [/\bre_[A-Za-z0-9]{6,}_[A-Za-z0-9]{6,}/, "Resend API key"],
  [/\bglpat-[A-Za-z0-9_-]{20,}/, "GitLab token"],
  [/\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/, "bearer token"],
]

/**
 * Personal data and secrets in recordings — warnings, not errors (false
 * positives happen): email addresses outside example.com / .org / .net and
 * strings that look like tokens. Recordings are committed to the project.
 */
export function scanRecordingSecrets(dir: string): string[] {
  const folder = path.join(dir, RECORDINGS_DIR)
  if (!existsSync(folder)) return []
  const warnings: string[] = []
  for (const file of readdirSync(folder).filter((f) => f.endsWith(".json")).sort()) {
    let data: unknown
    try {
      data = JSON.parse(readFileSync(path.join(folder, file), "utf8"))
    } catch {
      continue
    }
    const visit = (v: unknown, at: string) => {
      if (typeof v === "string") {
        for (const m of v.matchAll(EMAIL)) if (!PLACEHOLDER_DOMAIN.test(m[1]!)) warnings.push(`${RECORDINGS_DIR}/${file}: ${at} — looks like a real email address (${m[0]}); use @example.com`)
        const secret = looksLikeSecret(v) ?? EXTRA_TOKENS.find(([re]) => re.test(v))?.[1]
        if (secret) warnings.push(`${RECORDINGS_DIR}/${file}: ${at} — looks like a secret (${secret}); replace it with a fake value`)
      } else if (Array.isArray(v)) v.forEach((x, i) => visit(x, `${at}[${i}]`))
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) visit(x, at ? `${at}.${k}` : k)
    }
    visit(data, "")
  }
  return warnings
}
