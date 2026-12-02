import http from "node:http"
import type { AddressInfo } from "node:net"
import { afterAll, describe, expect, it } from "vitest"
import { BlockedAddressError, createSafeFetch, isAllowedAddress, keepsCredentials, parseAllowPrivate } from "./safe-fetch"

const blocked = (ip: string, allow = "") => !isAllowedAddress(ip, parseAllowPrivate(allow)).ok

describe("address classes", () => {
  it("block loopback, private, link-local and metadata by default", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "100.64.0.1", "169.254.169.254", "169.254.170.2", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fc00::1", "fd00:ec2::254", "168.63.129.16", "100.100.100.200"])
      expect(blocked(ip), ip).toBe(true)
  })
  it("see through IPv4 hidden in IPv6", () => {
    for (const ip of ["::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:169.254.169.254", "64:ff9b::a9fe:a9fe", "2002:a9fe:a9fe::1", "::ffff:10.0.0.1"]) expect(blocked(ip), ip).toBe(true)
  })
  it("let public addresses through", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8", "100.128.0.1"]) expect(blocked(ip), ip).toBe(false)
  })
  it("can unlock private ranges, never link-local or metadata", () => {
    expect(blocked("10.20.1.1", "10.20.0.0/16")).toBe(false)
    expect(blocked("10.21.1.1", "10.20.0.0/16")).toBe(true)
    expect(blocked("127.0.0.1", "127.0.0.0/8")).toBe(false)
    expect(blocked("::ffff:10.20.1.1", "10.20.0.0/16")).toBe(false)
    expect(blocked("169.254.169.254", "169.254.0.0/16,0.0.0.0/0")).toBe(true)
    expect(blocked("fd00:ec2::254", "fc00::/7")).toBe(true)
    expect(blocked("fe80::1", "fe80::/10")).toBe(true)
  })
  it("reject a malformed allow list instead of guessing", () => {
    expect(() => parseAllowPrivate("10.0.0.0/33")).toThrow(/prefix/)
    expect(() => parseAllowPrivate("not-an-ip")).toThrow(/not an IP/)
  })
})

const servers: http.Server[] = []
const listen = (handler: http.RequestListener) =>
  new Promise<{ port: number; seen: http.IncomingMessage[] }>((resolve) => {
    const seen: http.IncomingMessage[] = []
    const s = http.createServer((req, res) => (seen.push(req), handler(req, res)))
    servers.push(s)
    s.listen(0, "127.0.0.1", () => resolve({ port: (s.address() as AddressInfo).port, seen }))
  })
afterAll(() => Promise.all(servers.map((s) => new Promise((r) => s.close(r)))))

const fakeDns = (map: Record<string, string>) => ((host: string, _o: unknown, cb: (e: Error | null, a: unknown) => void) =>
  map[host] ? cb(null, [{ address: map[host], family: map[host]!.includes(":") ? 6 : 4 }]) : cb(new Error(`ENOTFOUND ${host}`), [])) as never

describe("safe fetch", () => {
  it("refuses a private target and never opens the connection", async () => {
    const { port, seen } = await listen((_q, r) => r.end("secret"))
    const f = createSafeFetch()
    await expect(f(`http://127.0.0.1:${port}/`)).rejects.toBeInstanceOf(BlockedAddressError)
    await expect(f("http://169.254.169.254/latest/meta-data/")).rejects.toThrow(/never reachable/)
    await expect(f("http://[::1]:1/")).rejects.toBeInstanceOf(BlockedAddressError)
    expect(seen).toHaveLength(0)
  })

  it("checks the address a name resolves to at connect time (DNS rebinding, allow-list or not)", async () => {
    const f = createSafeFetch({ allowPrivate: parseAllowPrivate("10.0.0.0/8"), lookup: fakeDns({ "rebind.test": "169.254.169.254", "internal.test": "127.0.0.1", "cloud.test": "192.168.1.9" }) })
    await expect(f("http://rebind.test/")).rejects.toBeInstanceOf(BlockedAddressError)
    await expect(f("http://internal.test/")).rejects.toThrow(/private address/)
    await expect(f("http://cloud.test/")).rejects.toThrow(/private address/)
  })

  it("connects to the validated address when private ranges are allowed", async () => {
    const { port, seen } = await listen((_q, r) => r.end("hello"))
    const f = createSafeFetch({ allowPrivate: parseAllowPrivate("127.0.0.0/8"), lookup: fakeDns({ "local.test": "127.0.0.1" }) })
    const res = await f(`http://local.test:${port}/x`)
    expect(await res.text()).toBe("hello")
    expect(seen[0]!.headers.host).toBe(`local.test:${port}`)
  })

  it("checks every redirect hop", async () => {
    const { port } = await listen((_q, r) => (r.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" }), r.end()))
    const f = createSafeFetch({ allowPrivate: parseAllowPrivate("127.0.0.0/8") })
    await expect(f(`http://127.0.0.1:${port}/`)).rejects.toThrow(/never reachable/)
  })

  it("drops credentials when a redirect leaves the origin, keeps them within it", async () => {
    const target = await listen((_q, r) => r.end("ok"))
    const same = await listen((q, r) => (q.url === "/start" ? (r.writeHead(302, { location: "/final" }), r.end()) : r.end("ok")))
    const cross = await listen((_q, r) => (r.writeHead(302, { location: `http://127.0.0.1:${target.port}/` }), r.end()))
    const f = createSafeFetch({ allowPrivate: parseAllowPrivate("127.0.0.0/8") })
    await f(`http://127.0.0.1:${cross.port}/`, { headers: { authorization: "Bearer secret", "x-keep": "1" } })
    expect(target.seen[0]!.headers.authorization).toBeUndefined()
    expect(target.seen[0]!.headers["x-keep"]).toBe("1")
    await f(`http://127.0.0.1:${same.port}/start`, { headers: { authorization: "Bearer secret" } })
    expect(same.seen[1]!.headers.authorization).toBe("Bearer secret")
  })

  it("stops redirect loops, caps bodies and decodes gzip", async () => {
    const loop = await listen((_q, r) => (r.writeHead(302, { location: "/" }), r.end()))
    const big = await listen((_q, r) => r.end("x".repeat(2000)))
    const gz = await listen(async (_q, r) => {
      const { gzipSync } = await import("node:zlib")
      r.writeHead(200, { "content-encoding": "gzip", "content-type": "application/json" })
      r.end(gzipSync(JSON.stringify({ a: 1 })))
    })
    const allow = parseAllowPrivate("127.0.0.0/8")
    await expect(createSafeFetch({ allowPrivate: allow, maxRedirects: 3 })(`http://127.0.0.1:${loop.port}/`)).rejects.toThrow(/redirects/)
    await expect(createSafeFetch({ allowPrivate: allow, maxBytes: 1000 })(`http://127.0.0.1:${big.port}/`)).rejects.toThrow(/larger than/)
    expect(await (await createSafeFetch({ allowPrivate: allow })(`http://127.0.0.1:${gz.port}/`)).json()).toEqual({ a: 1 })
  })

  it("refuses localhost through the real resolver", async () => {
    await expect(createSafeFetch()("http://localhost:9/")).rejects.toBeInstanceOf(BlockedAddressError)
  })

  it("refuses other schemes before any DNS lookup", async () => {
    const lookups: string[] = []
    const f = createSafeFetch({ lookup: ((h: string, _o: unknown, cb: (e: Error | null, a: unknown) => void) => (lookups.push(h), cb(null, [{ address: "8.8.8.8", family: 4 }]))) as never })
    for (const u of ["file:///etc/passwd", "ftp://evil.test/x", "gopher://evil.test/", "data:text/plain,hi"]) await expect(f(u)).rejects.toThrow(/only http and https/)
    expect(lookups).toEqual([])
  })

  it("refuses the metadata address in every spelling (decimal, octal, hex, short, IPv6-wrapped)", async () => {
    const f = createSafeFetch({ allowPrivate: parseAllowPrivate("10.0.0.0/8,127.0.0.0/8") })
    for (const u of ["http://2852039166/", "http://0251.0376.0251.0376/", "http://0xa9fea9fe/", "http://169.254.43518/", "http://[::ffff:a9fe:a9fe]/", "http://[::ffff:169.254.169.254]/", "http://[fd00:ec2::254]/", "http://169.254.170.2/v2/credentials", "http://0.0.0.0/", "http://[fe80::1]/"])
      await expect(f(u), u).rejects.toBeInstanceOf(BlockedAddressError)
  })

  it("treats IPv6 unique-local (fc00::/7) as private: refused until allowed", () => {
    expect(isAllowedAddress("fd12:3456::1").ok).toBe(false)
    expect(isAllowedAddress("fd12:3456::1", parseAllowPrivate("fd12:3456::/32")).ok).toBe(true)
  })

  it("drops credentials on a scheme change to the same host (https → http) as on a host change", () => {
    expect(keepsCredentials(new URL("https://api.example.com/a"), new URL("https://api.example.com/b"))).toBe(true)
    expect(keepsCredentials(new URL("https://api.example.com/a"), new URL("http://api.example.com/a"))).toBe(false)
    expect(keepsCredentials(new URL("https://api.example.com/a"), new URL("https://api.example.com:8443/a"))).toBe(false)
    expect(keepsCredentials(new URL("https://api.example.com/a"), new URL("https://evil.example.com/a"))).toBe(false)
  })

  it("ignores proxy variables: the request goes to the checked target, never to a proxy", async () => {
    const proxy = await listen((_q, r) => r.end("proxied"))
    const target = await listen((_q, r) => r.end("direct"))
    const saved = { HTTP_PROXY: process.env.HTTP_PROXY, http_proxy: process.env.http_proxy, NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY }
    process.env.HTTP_PROXY = process.env.http_proxy = `http://127.0.0.1:${proxy.port}`
    process.env.NODE_USE_ENV_PROXY = "1"
    try {
      const res = await createSafeFetch({ allowPrivate: parseAllowPrivate("127.0.0.0/8") })(`http://127.0.0.1:${target.port}/`)
      expect(await res.text()).toBe("direct")
      expect(proxy.seen).toHaveLength(0)
    } finally {
      for (const [k, v] of Object.entries(saved)) v === undefined ? delete process.env[k] : (process.env[k] = v)
    }
  })
})
