import dns from "node:dns"
import http from "node:http"
import https from "node:https"
import net from "node:net"
import zlib from "node:zlib"

/**
 * An outbound `fetch` that cannot be pointed at the machine it runs on or at
 * the cloud around it (SSRF). The Portal runs in a customer's cloud, often
 * with an IAM role, and connectors (also a customer's own) call URLs that
 * come from data. So:
 *
 * - the address is checked **when the socket connects** (a custom `lookup`),
 *   which is the address actually used — a hostname that resolves to a public
 *   IP in one lookup and a private one in the next (DNS rebinding) never gets
 *   through; IP literals are checked before connecting (no lookup happens);
 * - redirects are followed by hand, each hop checked the same way, and the
 *   credentials headers are dropped when a redirect leaves the origin;
 * - never reachable, not even when an admin allows private ranges: link-local
 *   (169.254.0.0/16 — EC2, ECS, GCP metadata — and fe80::/10), multicast,
 *   0.0.0.0/8, and the well-known metadata addresses of other clouds;
 * - private and loopback ranges (RFC 1918, 100.64/10, 127/8, ::1, fc00::/7, …)
 *   are refused unless an admin lists them in `BODASH_HTTP_ALLOW_PRIVATE`;
 * - other spellings of an address (decimal `2852039166`, octal `0251.0376…`,
 *   hex, IPv4 inside IPv6) end up as the same address: the URL parser
 *   normalises IPv4 literals, and the IPv6 forms are unwrapped here;
 * - proxy variables are ignored (own agents): through a proxy the check would
 *   see the proxy, not the target.
 */

export const ENV_HTTP_ALLOW_PRIVATE = "BODASH_HTTP_ALLOW_PRIVATE"

export class BlockedAddressError extends Error {
  constructor(readonly host: string, readonly address: string, why: string) {
    super(`Refused to connect to ${host} (${address}): ${why}`)
    this.name = "BlockedAddressError"
  }
}

// ---- addresses -------------------------------------------------------------------------

type Bytes = number[]
export interface Cidr {
  bytes: Bytes
  bits: number
}

function parseV4(s: string): Bytes | undefined {
  const parts = s.split(".")
  if (parts.length !== 4) return undefined
  const out = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN))
  return out.every((n) => n >= 0 && n <= 255) ? out : undefined
}

function parseV6(input: string): Bytes | undefined {
  let s = input.split("%")[0]!
  if (s.includes(".")) {
    const at = s.lastIndexOf(":")
    const v4 = parseV4(s.slice(at + 1))
    if (!v4) return undefined
    s = `${s.slice(0, at + 1)}${((v4[0]! << 8) | v4[1]!).toString(16)}:${((v4[2]! << 8) | v4[3]!).toString(16)}`
  }
  const halves = s.split("::")
  if (halves.length > 2) return undefined
  const head = halves[0] ? halves[0].split(":") : []
  const tail = halves[1] ? halves[1].split(":") : []
  let groups: string[]
  if (halves.length === 1) groups = head
  else {
    const missing = 8 - head.length - tail.length
    if (missing < 1) return undefined
    groups = [...head, ...Array<string>(missing).fill("0"), ...tail]
  }
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-fA-F]{1,4}$/.test(g))) return undefined
  return groups.flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255])
}

export function parseAddress(ip: string): Bytes | undefined {
  if (net.isIPv4(ip)) return parseV4(ip)
  if (net.isIPv6(ip)) return parseV6(ip)
  return undefined
}

export function parseCidr(text: string): Cidr {
  const [addr, len] = text.trim().split("/")
  const bytes = addr ? parseAddress(addr) : undefined
  if (!bytes) throw new Error(`"${text}" is not an IP address or CIDR range`)
  const bits = len === undefined ? bytes.length * 8 : Number(len)
  if (!Number.isInteger(bits) || bits < 0 || bits > bytes.length * 8) throw new Error(`"${text}" has an invalid prefix length`)
  return { bytes, bits }
}

const contains = (c: Cidr, b: Bytes) => {
  if (c.bytes.length !== b.length) return false
  for (let i = 0; i < c.bits; i++) if (((c.bytes[i >> 3]! ^ b[i >> 3]!) >> (7 - (i & 7))) & 1) return false
  return true
}

const list = (...cidrs: string[]) => cidrs.map(parseCidr)

/** Never reachable. */
const NEVER = list(
  "0.0.0.0/8", "169.254.0.0/16", "224.0.0.0/4", "240.0.0.0/4",
  "100.100.100.200/32", "192.0.0.192/32", "168.63.129.16/32",
  "::/128", "fe80::/10", "ff00::/8", "fd00:ec2::254/128",
)
/** Reachable only when an admin allows the range. */
const PRIVATE = list(
  "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.168.0.0/16",
  "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24",
  "::/96", "fc00::/7", "fec0::/10", "2001:db8::/32",
)
const V4_MAPPED = parseCidr("::ffff:0:0/96")
const NAT64 = parseCidr("64:ff9b::/96")
const SIXTO4 = parseCidr("2002::/16")

export type AddressClass = "public" | "private" | "never"

/** The IPv4 address hidden inside a v6 one (mapped, NAT64, 6to4), which is what a connection really reaches. */
const embeddedV4 = (b: Bytes): Bytes | undefined =>
  contains(V4_MAPPED, b) || contains(NAT64, b) ? b.slice(12) : contains(SIXTO4, b) ? b.slice(2, 6) : undefined

export function classify(b: Bytes): AddressClass {
  const inner = b.length === 16 ? embeddedV4(b) : undefined
  if (inner) return classify(inner)
  if (NEVER.some((c) => contains(c, b))) return "never"
  return PRIVATE.some((c) => contains(c, b)) ? "private" : "public"
}

/** May this address be connected to, given the ranges an admin allowed? */
export function isAllowedAddress(ip: string, allowPrivate: Cidr[] = []): { ok: true } | { ok: false; why: string } {
  const b = parseAddress(ip)
  if (!b) return { ok: false, why: "not a valid IP address" }
  const c = classify(b)
  if (c === "public") return { ok: true }
  if (c === "never") return { ok: false, why: "link-local, metadata and other reserved addresses are never reachable" }
  const target = (b.length === 16 && embeddedV4(b)) || b
  return allowPrivate.some((a) => contains(a, target) || contains(a, b)) ? { ok: true } : { ok: false, why: `private address (allow a range with ${ENV_HTTP_ALLOW_PRIVATE})` }
}

/** `BODASH_HTTP_ALLOW_PRIVATE=10.20.0.0/16,192.168.1.5`. Throws on a malformed entry, so a typo does not silently open nothing (or everything). */
export function parseAllowPrivate(raw: string | undefined): Cidr[] {
  return (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean).map(parseCidr)
}

// ---- fetch -----------------------------------------------------------------------------

type LookupFn = (hostname: string, options: dns.LookupOptions, cb: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void) => void

export interface SafeFetchOptions {
  allowPrivate?: Cidr[]
  maxRedirects?: number
  /** Largest response body accepted (default 25 MB). */
  maxBytes?: number
  timeoutMs?: number
  /** For tests: replaces DNS. */
  lookup?: LookupFn
}

const REDIRECTS = new Set([301, 302, 303, 307, 308])

/** Credentials go with a redirect only to the same origin: scheme, host and port (https → http on the same host drops them too). */
export const keepsCredentials = (from: URL, to: URL) => from.origin === to.origin
const CREDENTIAL_HEADERS = ["authorization", "cookie", "proxy-authorization"]

export function createSafeFetch(opts: SafeFetchOptions = {}) {
  const { allowPrivate = [], maxRedirects = 5, maxBytes = 25 * 1024 * 1024, timeoutMs = 30_000 } = opts
  const resolve = opts.lookup ?? (dns.lookup as unknown as LookupFn)

  // Own agents: proxy variables (HTTP(S)_PROXY, NODE_USE_ENV_PROXY) never apply. Through a proxy the guard would
  // see the proxy's address, not the target's, so connectors connect directly (docs/DEPLOY.md › Outbound requests).
  const agents = { "http:": new http.Agent({ keepAlive: true }), "https:": new https.Agent({ keepAlive: true }) }

  const guardedLookup: LookupFn = (hostname, options, cb) => {
    resolve(hostname, { ...options, all: true }, (err, addrs) => {
      if (err) return cb(err, "")
      const list = addrs as dns.LookupAddress[]
      for (const a of list) {
        const v = isAllowedAddress(a.address, allowPrivate)
        if (!v.ok) return cb(new BlockedAddressError(hostname, a.address, v.why), "")
      }
      if (options.all) cb(null, list)
      else cb(null, list[0]!.address, list[0]!.family)
    })
  }

  function once(url: URL, method: string, headers: Headers, body: Buffer | undefined, signal: AbortSignal | undefined): Promise<{ res: http.IncomingMessage; url: URL }> {
    return new Promise((resolveReq, reject) => {
      if (url.protocol !== "http:" && url.protocol !== "https:") return reject(new Error(`Refused ${url.protocol} URL (only http and https)`))
      const host = url.hostname.replace(/^\[|\]$/g, "")
      if (net.isIP(host)) {
        const v = isAllowedAddress(host, allowPrivate)
        if (!v.ok) return reject(new BlockedAddressError(host, host, v.why)) // a literal never reaches `lookup`
      }
      const lib = url.protocol === "https:" ? https : http
      const out: Record<string, string> = {}
      headers.forEach((v, k) => (out[k] = v))
      const agent = agents[url.protocol as "http:" | "https:"]
      const req = lib.request(url, { method, headers: out, lookup: guardedLookup as never, agent, timeout: timeoutMs, signal }, (res) => resolveReq({ res, url }))
      req.on("timeout", () => req.destroy(new Error(`Request to ${url.host} timed out after ${timeoutMs / 1000}s`)))
      req.on("error", reject)
      req.end(body)
    })
  }

  async function readBody(res: http.IncomingMessage): Promise<Buffer> {
    const encoding = String(res.headers["content-encoding"] ?? "").toLowerCase()
    const stream: NodeJS.ReadableStream = encoding === "gzip" || encoding === "x-gzip" ? res.pipe(zlib.createGunzip()) : encoding === "deflate" ? res.pipe(zlib.createInflate()) : encoding === "br" ? res.pipe(zlib.createBrotliDecompress()) : res
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of stream) {
      size += (chunk as Buffer).length
      if (size > maxBytes) {
        res.destroy()
        throw new Error(`Response larger than ${Math.round(maxBytes / 1024 / 1024)} MB`)
      }
      chunks.push(chunk as Buffer)
    }
    return Buffer.concat(chunks)
  }

  return async function safeFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
    let url = new URL(String(input))
    let method = (init.method ?? "GET").toUpperCase()
    const headers = new Headers(init.headers)
    if (!headers.has("accept-encoding")) headers.set("accept-encoding", "gzip, deflate, br")
    let body: Buffer | undefined =
      init.body == null ? undefined : typeof init.body === "string" ? Buffer.from(init.body) : init.body instanceof URLSearchParams ? Buffer.from(init.body.toString()) : init.body instanceof Uint8Array ? Buffer.from(init.body) : undefined
    if (init.body != null && !body) throw new Error("safeFetch supports string, URLSearchParams and binary bodies only")
    if (init.body instanceof URLSearchParams && !headers.has("content-type")) headers.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8")

    for (let hop = 0; ; hop++) {
      const { res } = await once(url, method, headers, body, init.signal ?? undefined)
      const location = res.headers.location
      if (REDIRECTS.has(res.statusCode ?? 0) && location && init.redirect !== "manual") {
        res.resume()
        if (hop >= maxRedirects) throw new Error(`More than ${maxRedirects} redirects from ${input}`)
        const next = new URL(location, url)
        if (!keepsCredentials(url, next)) for (const h of CREDENTIAL_HEADERS) headers.delete(h)
        if (res.statusCode === 303 || ((res.statusCode === 301 || res.statusCode === 302) && method === "POST")) {
          method = "GET"
          body = undefined
          headers.delete("content-type")
          headers.delete("content-length")
        }
        url = next
        continue
      }
      const data = await readBody(res)
      const out = new Headers()
      for (const [k, v] of Object.entries(res.headers)) {
        if (v === undefined || k === "content-encoding" || k === "content-length") continue
        for (const one of Array.isArray(v) ? v : [v]) out.append(k, one)
      }
      const status = res.statusCode ?? 200
      return new Response(status === 204 || status === 205 || status === 304 ? null : new Uint8Array(data), { status, statusText: res.statusMessage, headers: out })
    }
  }
}
