import "server-only"

import { createHash } from "node:crypto"
import { QueryBudgetError, type Credentials } from "@bodash/core"
import { createSafeFetch, ENV_HTTP_ALLOW_PRIVATE, parseAllowPrivate } from "@bodash/core/server"

/**
 * HTTP per connection (docs/SCOPE.md › Fetching). Connectors get it as
 * `ctx.http` instead of the global fetch:
 *
 * - **Shared cache** across widgets: several blocks reading the same commits
 *   make one request. Entries are fresh for FRESH_MS, then revalidated with
 *   ETag / If-None-Match (GitHub does not count 304s against the rate limit).
 * - **Keyed by connection + credentials fingerprint**: data of one account never
 *   serves another, and changing a connection's credentials starts a new cache.
 * - **Concurrency limit per connection**: rate limits count per token, not per widget.
 * - **No SSRF**: requests go through `safeFetch` (core `safe-fetch.ts`): loopback,
 *   private ranges and cloud metadata addresses are refused after DNS resolution
 *   and on every redirect, for every connector — also a customer's own. An admin
 *   can allow internal ranges with `BODASH_HTTP_ALLOW_PRIVATE`; link-local
 *   (metadata) stays unreachable.
 * - **Request budget per widget fetch**: network requests (incl. 304s) count;
 *   fresh cache hits do not. Over budget → `QueryBudgetError`.
 */

const FRESH_MS = 15_000
const MAX_ENTRIES = 500
const CONCURRENCY = 6
export const REQUEST_BUDGET = 60

interface Entry {
  status: number
  headers: [string, string][]
  body: string
  etag?: string
  at: number
}

/** One guard per process; a malformed allow list fails the first request loudly instead of silently opening or closing everything. */
let guard: ReturnType<typeof createSafeFetch> | undefined
const safeFetch: typeof fetch = (input, init) => (guard ??= createSafeFetch({ allowPrivate: parseAllowPrivate(process.env[ENV_HTTP_ALLOW_PRIVATE]) }))(input as string | URL, init)

const cache = new Map<string, Entry>()
const inflight = new Map<string, Promise<Entry>>()

/** Counter shared by every request of one widget fetch. */
export interface Budget {
  max: number
  used: number
}

export const newBudget = (max = REQUEST_BUDGET): Budget => ({ max, used: 0 })

/** Drops the cached responses (a connection changed on another instance). */
export const clearHttpCache = () => cache.clear()

// ---- concurrency gate per connection ------------------------------------------

const gates = new Map<string, { active: number; queue: (() => void)[] }>()

async function gated<T>(key: string, run: () => Promise<T>): Promise<T> {
  let gate = gates.get(key)
  if (!gate) gates.set(key, (gate = { active: 0, queue: [] }))
  if (gate.active >= CONCURRENCY) await new Promise<void>((resolve) => gate!.queue.push(resolve))
  gate.active++
  try {
    return await run()
  } finally {
    gate.active--
    gate.queue.shift()?.()
  }
}

// ---- client ------------------------------------------------------------------

const fingerprint = (connection: string, credentials: Credentials | undefined) =>
  createHash("sha256").update(connection).update("\0").update(JSON.stringify(credentials ?? {})).digest("hex").slice(0, 16)

const toResponse = (e: Entry) => new Response(e.body, { status: e.status, headers: e.headers })

function remember(key: string, entry: Entry) {
  cache.delete(key) // re-insert = most recently used last
  cache.set(key, entry)
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!)
}

export function connectionHttp(connection: string, credentials: Credentials | undefined, budget: Budget) {
  const fp = fingerprint(connection, credentials)

  const spend = () => {
    if (budget.used >= budget.max) throw new QueryBudgetError(`request budget of ${budget.max} per widget reached`)
    budget.used++
  }

  return async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
    const method = (init.method ?? "GET").toUpperCase()
    if (method !== "GET") {
      spend()
      return gated(fp, () => safeFetch(input, { ...init, cache: "no-store" }))
    }
    const key = `${fp} ${String(input)}`
    const cached = cache.get(key)
    if (cached && Date.now() - cached.at < FRESH_MS) return toResponse(cached)
    const pending = inflight.get(key)
    if (pending) return toResponse(await pending)

    spend()
    const request = gated(fp, async (): Promise<Entry> => {
      const headers = new Headers(init.headers)
      if (cached?.etag) headers.set("If-None-Match", cached.etag)
      const res = await safeFetch(input, { ...init, headers, cache: "no-store" })
      if (res.status === 304 && cached) {
        const fresh = { ...cached, at: Date.now() }
        remember(key, fresh)
        return fresh
      }
      // The body is stored decoded — drop headers that describe the wire format.
      const kept = [...res.headers.entries()].filter(([k]) => k !== "content-encoding" && k !== "content-length")
      const entry: Entry = { status: res.status, headers: kept, body: await res.text(), etag: res.headers.get("etag") ?? undefined, at: Date.now() }
      if (res.ok) remember(key, entry)
      return entry
    })
    inflight.set(key, request)
    try {
      return toResponse(await request)
    } finally {
      inflight.delete(key)
    }
  }
}
