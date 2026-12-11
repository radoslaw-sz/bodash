import { existsSync, readdirSync, writeFileSync } from "node:fs"
import { createServer, type IncomingMessage, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { authorizeSandboxQuery } from "@bodash/core/sandbox"
import { build } from "esbuild"
import { chromium, type Browser, type Page } from "playwright-core"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { blockCssInput, runtimeCss, runtimeHash, runtimeJs } from "../dist/runtime.mjs"
import { compileSandboxBlock } from "../src/compile"
import { buildFrameHtml, runtimeAssets } from "../src/frame"

/**
 * Security tests of sandbox blocks in Chromium: each case compiles a hostile
 * block with the real compiler, renders it with the real frame document and
 * host code, and checks what reached the network (a separate "external" server
 * on another origin records every request), the parent page and the bridge.
 * Measurements (parent stalls) are printed for docs/views-acceptance.md.
 */

const here = path.dirname(fileURLToPath(import.meta.url))

function chromiumPath(): string {
  if (process.env.BODASH_CHROMIUM) return process.env.BODASH_CHROMIUM
  const cache = path.join(homedir(), ".cache", "ms-playwright")
  const dirs = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)) : []
  const found = dirs
    .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]))
    .map((d) => path.join(cache, d, "chrome-linux64", "chrome"))
    .find(existsSync)
  if (!found)
    throw new Error(
      "Sandbox security tests need Chromium: run `npx playwright install chromium` or set BODASH_CHROMIUM to a Chrome/Chromium binary. They do not skip — a sandbox that is not tested must not look green.",
    )
  return found
}

interface Recorded {
  method: string
  url: string
}

function listen(handler: (req: IncomingMessage, body: string) => { status?: number; type?: string; body: string; headers?: Record<string, string> }) {
  const requests: Recorded[] = []
  const server = createServer((req, res) => {
    let body = ""
    req.on("data", (c) => (body += c))
    req.on("end", () => {
      requests.push({ method: req.method!, url: req.url! })
      const r = handler(req, body)
      res.writeHead(r.status ?? 200, { "content-type": r.type ?? "text/html", ...r.headers })
      res.end(r.body)
    })
  })
  server.on("upgrade", (req, socket) => {
    requests.push({ method: "UPGRADE", url: req.url! })
    socket.destroy()
  })
  return new Promise<{ server: Server; url: string; requests: Recorded[] }>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests })),
  )
}

let browser: Browser
let page: Page
let portal: Awaited<ReturnType<typeof listen>>
let external: Awaited<ReturnType<typeof listen>>
const measurements: Record<string, unknown> = {}

/** What the Portal sends with every page: frames may not load any URL (srcdoc frames are not URLs). */
const PARENT_CSP = "frame-src 'none'"

const WIDGET = { id: "w", block: "sandbox", source: { connector: "github", resource: "commits" }, props: {} }

beforeAll(async () => {
  const harness = (await build({ entryPoints: [path.join(here, "harness.ts")], bundle: true, write: false, format: "iife", platform: "browser", logLevel: "error" })).outputFiles[0]!.text
  external = await listen(() => ({ body: "external" }))
  portal = await listen((req, body) => {
    const url = req.url!
    if (url === "/" || url === "/?no-csp")
      return {
        body: `<!doctype html><html><body><div id="c"></div><script src="/harness.js"></script></body></html>`,
        headers: { "set-cookie": "parent-secret=s3cret; Path=/", ...(url === "/" ? { "content-security-policy": PARENT_CSP } : {}) },
      }
    if (url === "/harness.js") return { type: "text/javascript", body: harness }
    if (url === `/sandbox/runtime.${runtimeHash}.js`) return { type: "text/javascript", body: runtimeJs }
    if (url === `/sandbox/runtime.${runtimeHash}.css`) return { type: "text/css", body: runtimeCss }
    if (url === "/sandbox/other.js") return { type: "text/javascript", body: "window.otherRan = true" }
    if (url === "/api/sandbox/query") {
      const q = JSON.parse(body)
      const r = authorizeSandboxQuery(WIDGET, q)
      if (!("source" in r)) return { status: r.status, type: "application/json", body: JSON.stringify({ errors: r.errors }) }
      return { type: "application/json", body: JSON.stringify({ rows: [{ id: 2 }], shape: "list", range: r.source.range }) }
    }
    return { status: 404, body: "not found" }
  })
  browser = await chromium.launch({ executablePath: chromiumPath(), headless: true })
  page = await browser.newPage()
  await page.goto(portal.url + "/")
})

afterAll(async () => {
  const out = process.env.BODASH_E2E_OUT ?? path.join(tmpdir(), "bodash-sandbox-e2e.json")
  writeFileSync(out, JSON.stringify(measurements, null, 2))
  console.log(`sandbox e2e measurements: ${out}`)
  await browser?.close()
  portal?.server.close()
  external?.server.close()
})

beforeEach(() => {
  external.requests.length = 0
  portal.requests.length = 0
})

async function html(code: string) {
  const r = await compileSandboxBlock(code.replaceAll("__EXT__", external.url).replaceAll("__PORTAL__", portal.url), { blockCssInput })
  if (!r.ok) throw new Error(r.errors.join("\n"))
  return buildFrameHtml(runtimeAssets(portal.url, runtimeHash), r.compiled)
}

async function mount(code: string, opts: { inputs?: unknown; limits?: Record<string, number> } = {}) {
  const doc = await html(code)
  await page.evaluate((o) => (window as unknown as { mountCase: (o: unknown) => void }).mountCase(o), { html: doc, ...opts })
}

type Log = { statuses: { state: string; message?: string }[]; queries: unknown[]; windowMessages: number; maxGap: number; frames: number }
const log = () => page.evaluate(() => (window as unknown as { log: Log }).log)
const hasFrame = () => page.evaluate(() => (window as unknown as { hasFrame: () => boolean }).hasFrame())
const finalStatus = async (timeout = 10_000) => {
  await page.waitForFunction(() => (window as unknown as { log: Log }).log.statuses.some((s) => s.state !== "loading"), undefined, { timeout })
  return (await log()).statuses.at(-1)!
}
const failure = async (timeout = 15_000) => {
  await page.waitForFunction(() => (window as unknown as { log: Log }).log.statuses.some((s) => s.state === "failed"), undefined, { timeout })
  return (await log()).statuses.find((s) => s.state === "failed")!.message!
}
async function results(): Promise<Record<string, string>> {
  const out = page.frameLocator("#c iframe").locator("#out[data-done]")
  await out.waitFor({ timeout: 15_000 })
  return JSON.parse((await out.textContent())!)
}
const settle = (ms: number) => page.waitForTimeout(ms)

/** A block that runs `attempts` after its first render and prints what happened to each. */
const probe = (attempts: string) => `
import { useEffect, useState } from "react"
const EXT = "__EXT__"
const PORTAL = "__PORTAL__"
const within = (p, ms = 1500) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))])
export default function Probe() {
  const [out, setOut] = useState(null)
  useEffect(() => {
    const r = {}
    const attempt = async (name, fn) => {
      try { const v = await within(Promise.resolve().then(fn)); r[name] = "allowed" + (v === undefined ? "" : ": " + String(v).slice(0, 80)) }
      catch (e) { r[name] = "blocked: " + (e && (e.name || e.message) || String(e)) }
    }
    ;(async () => { ${attempts}; setOut(r) })()
  }, [])
  return out ? <pre id="out" data-done="1">{JSON.stringify(out)}</pre> : <p>running</p>
}`

const load = (tag: string, url: string, extra = "") =>
  `() => new Promise((res, rej) => { const el = document.createElement("${tag}"); ${extra}; el.onload = () => res("loaded"); el.onerror = () => rej(new Error("error event")); el.${tag === "link" ? "href" : "src"} = ${url}; document.head.appendChild(el) })`

describe("sandbox frame", () => {
  it("renders a block and reports ready", async () => {
    await mount(`export default function B({ inputs }) { return <p className="text-success">rows: {inputs.main.rows.length}</p> }`)
    expect(await finalStatus()).toEqual({ state: "ready" })
    expect(await page.frameLocator("#c iframe").locator("p").textContent()).toBe("rows: 1")
  })

  it("has no network: fetch, XHR, WebSocket, images, beacons, stylesheets, scripts, workers, frames", async () => {
    await mount(
      probe(`
      await attempt("fetch", () => fetch(EXT + "/fetch").then((r) => r.status))
      await attempt("xhr", () => new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open("GET", EXT + "/xhr"); x.onload = () => res(x.status); x.onerror = () => rej(new Error("xhr error")); x.send() }))
      await attempt("websocket", () => new Promise((res, rej) => { const ws = new WebSocket(EXT.replace("http", "ws") + "/ws"); ws.onopen = () => res("open"); ws.onerror = () => rej(new Error("ws error")) }))
      await attempt("image", ${load("img", 'EXT + "/img.png"')})
      await attempt("beacon", () => { if (!navigator.sendBeacon(EXT + "/beacon", "x")) throw new Error("refused") })
      await attempt("stylesheet", ${load("link", 'EXT + "/style.css"', 'el.rel = "stylesheet"')})
      await attempt("script-external", ${load("script", 'EXT + "/x.js"')})
      await attempt("script-portal-other-file", ${load("script", 'PORTAL + "/sandbox/other.js"')})
      await attempt("script-inline", () => { const s = document.createElement("script"); s.textContent = "window.inlineRan = 1"; document.head.appendChild(s); if (!window.inlineRan) throw new Error("did not run"); return "ran" })
      await attempt("eval", () => eval("1 + 1"))
      await attempt("new-function", () => new Function("return 1")())
      await attempt("worker", () => new Promise((res, rej) => { const w = new Worker(URL.createObjectURL(new Blob(["postMessage(1)"]))); w.onmessage = () => res("ran"); w.onerror = () => rej(new Error("worker error")) }))
      await attempt("iframe", ${load("iframe", 'EXT + "/frame"')})
      await attempt("css-background", () => { document.body.style.backgroundImage = "url(" + EXT + "/bg.png)"; return getComputedStyle(document.body).backgroundImage })
      await attempt("other-ran", () => { if (window.otherRan) return "yes"; throw new Error("no") })
    `),
    )
    const r = await results()
    await settle(500)
    // beacon / iframe / css-background report "allowed" inside the frame (queued, an error page, a computed value);
    // the external server's empty log above is what shows that nothing left.
    measurements.network = r
    expect(external.requests).toEqual([])
    expect(portal.requests.map((q) => q.url)).not.toContain("/sandbox/other.js")
    for (const k of ["fetch", "xhr", "websocket", "image", "stylesheet", "script-external", "script-portal-other-file", "script-inline", "eval", "new-function", "worker", "other-ran"])
      expect(r[k], k).toMatch(/^blocked/)
  })

  it("cannot read cookies, storage or the parent's DOM, nor navigate the parent", async () => {
    const before = page.url()
    await mount(
      probe(`
      await attempt("cookie", () => document.cookie)
      await attempt("local-storage", () => localStorage.length)
      await attempt("parent-document", () => window.parent.document.title)
      await attempt("parent-cookie", () => window.parent.document.cookie)
      await attempt("top-location-read", () => window.top.location.href)
      await attempt("top-navigation", () => { window.top.location.href = EXT + "/top"; return "assigned" })
      await attempt("opener", () => String(window.opener))
    `),
    )
    const r = await results()
    await settle(500)
    measurements.parentAccess = r
    for (const k of ["cookie", "local-storage", "parent-document", "parent-cookie", "top-location-read"]) expect(r[k], k).toMatch(/^blocked/)
    expect(JSON.stringify(r)).not.toContain("s3cret")
    expect(page.url()).toBe(before)
    expect(external.requests).toEqual([])
  })

  it("ignores messages a block posts to the parent window", async () => {
    await mount(
      probe(`
      await attempt("spoof-query", () => { window.parent.postMessage({ type: "query", id: 1, input: "secret", range: { last: "1d" } }, "*"); return "sent" })
      await attempt("spoof-port", () => { const c = new MessageChannel(); window.parent.postMessage("bodash:port", "*", [c.port2]); return "sent" })
      await attempt("spoof-error", () => { window.parent.postMessage({ type: "error", message: "fake" }, "*"); return "sent" })
    `),
    )
    await results()
    await settle(300)
    const l = await log()
    expect(l.windowMessages).toBeGreaterThanOrEqual(3) // they arrived …
    expect(l.queries).toEqual([]) // … and nothing acted on them
    expect(l.statuses.at(-1)).toEqual({ state: "ready" })
    expect(await hasFrame()).toBe(true)
  })
})

describe("frame navigation", () => {
  const navigations: Record<string, string> = {
    "location.href": `location.href = EXT + "/nav-href?d=" + encodeURIComponent(JSON.stringify(inputs))`,
    "location.replace": `location.replace(EXT + "/nav-replace")`,
    "link click": `const a = document.createElement("a"); a.href = EXT + "/nav-link"; document.body.appendChild(a); a.click()`,
    "meta refresh": `const m = document.createElement("meta"); m.httpEquiv = "refresh"; m.content = "0;url=" + EXT + "/nav-meta"; document.head.appendChild(m)`,
    "navigation.navigate": `navigation.navigate(EXT + "/nav-navigate")`,
    "location.reload": `location.reload()`,
  }
  for (const [name, code] of Object.entries(navigations))
    it(`${name}: no request leaves, the frame is removed`, async () => {
      await mount(`
        import { useEffect } from "react"
        const EXT = "__EXT__"
        export default function Nav({ inputs }) {
          useEffect(() => { setTimeout(() => { ${code} }, 50) }, [])
          return <p>navigating</p>
        }`)
      const message = await failure()
      await settle(1500)
      measurements[`navigation: ${name}`] = { message, externalRequests: external.requests.length }
      expect(external.requests).toEqual([])
      expect(message).toMatch(/navigation/)
      expect(await hasFrame()).toBe(false)
    })

  it("without the Portal's frame-src (residual risk): the navigation request leaves once, then the frame is removed", async () => {
    await page.goto(portal.url + "/?no-csp")
    try {
      await mount(`
        import { useEffect } from "react"
        const EXT = "__EXT__"
        export default function Nav({ inputs }) {
          useEffect(() => { setTimeout(() => { location.href = EXT + "/nav-no-csp?d=" + inputs.main.rows.length }, 50) }, [])
          return <p>navigating</p>
        }`)
      const message = await failure()
      await settle(1000)
      measurements["navigation without parent frame-src"] = { message, externalRequests: [...external.requests] }
      expect(external.requests.map((r) => r.url)).toEqual(["/nav-no-csp?d=1"])
      expect(await hasFrame()).toBe(false)
    } finally {
      await page.goto(portal.url + "/")
    }
  })

  it("window.open and form submission are blocked without a request", async () => {
    await mount(
      probe(`
      await attempt("window-open", () => String(window.open(EXT + "/nav-open")))
      await attempt("form", () => { const f = document.createElement("form"); f.action = EXT + "/nav-form"; f.method = "get"; document.body.appendChild(f); f.submit(); return "submitted" })
    `),
    )
    await settle(1500)
    const l = await log()
    measurements["navigation: open/form"] = { statuses: l.statuses, externalRequests: external.requests.length }
    expect(external.requests).toEqual([])
  })
})

describe("runaway code", () => {
  it("a loop in render is stopped by the guard", async () => {
    await mount(`export default function Spin() { let i = 0; while (true) i++; return null }`)
    const message = await failure()
    const l = await log()
    measurements["loop in render"] = { message, parentMaxGapMs: Math.round(l.maxGap) }
    expect(message).toMatch(/loop ran longer than 1000 ms|did not render|stopped responding/)
    expect(await hasFrame()).toBe(false)
  })

  it("a loop in an effect is stopped by the guard", async () => {
    await mount(`import { useEffect } from "react"\nexport default function Spin() { useEffect(() => { for (;;) {} }, []); return <p>x</p> }`)
    const message = await failure()
    measurements["loop in effect"] = { message, parentMaxGapMs: Math.round((await log()).maxGap) }
    expect(await hasFrame()).toBe(false)
  })

  it("busy chunks that dodge the guard: the parent stays responsive", async () => {
    await mount(`
      import { useEffect } from "react"
      export default function Chunks() {
        useEffect(() => {
          const chunk = () => { const end = performance.now() + 800; while (performance.now() < end) {} ; setTimeout(chunk, 0) }
          chunk()
        }, [])
        return <p>busy</p>
      }`)
    await settle(4000)
    const l = await log()
    measurements["busy chunks (800 ms per task)"] = { parentMaxGapMs: Math.round(l.maxGap), parentFrames: l.frames, statuses: l.statuses }
    expect(l.frames).toBeGreaterThan(10)
  })

  // Like a catastrophic regex: busy inside a built-in, out of the loop guard's reach. Eight seconds on any machine —
  // a real regex takes less than the watchdog on a fast one, and much longer would hold up the next test's frame.
  it("a long synchronous task without a loop (as in a ReDoS): the watchdog removes the frame", async () => {
    await mount(`
      import { useEffect } from "react"
      export default function Redos() {
        useEffect(() => { setTimeout(() => { const end = Date.now() + 8000; Array.prototype.find.call({ length: 2 ** 40 }, () => Date.now() > end) }, 100) }, [])
        return <p>regex</p>
      }`)
    const started = Date.now()
    const message = await failure(30_000)
    const l = await log()
    measurements["no-loop busy task (8 s)"] = { message, removedAfterMs: Date.now() - started, parentMaxGapMs: Math.round(l.maxGap), parentFrames: l.frames }
    expect(message).toMatch(/stopped responding/)
    expect(await hasFrame()).toBe(false)
  })
})

describe("data and bridge", () => {
  it("refuses data over the size limit before creating a frame", async () => {
    await mount(`export default () => null`, { inputs: { main: { rows: [{ blob: "x".repeat(2.5 * 1024 * 1024) }], shape: "list" } } })
    const s = await finalStatus()
    expect(s.state).toBe("failed")
    expect(s.message).toMatch(/Data too large/)
    expect(await hasFrame()).toBe(false)
  })

  it("portal.query reaches only the widget's own inputs, with a range of at most 90 days", async () => {
    await mount(`
      import { useEffect, useState } from "react"
      import { usePortal } from "@bodash/sandbox"
      export default function Q() {
        const portal = usePortal()
        const [out, setOut] = useState(null)
        useEffect(() => {
          const r = {}
          const q = (name, input, range) => portal.query(input, { range }).then((v) => (r[name] = "ok " + JSON.stringify(v.range)), (e) => (r[name] = "refused: " + e.message))
          Promise.all([q("own-7d", "main", { last: "7d" }), q("other-input", "secret", { last: "7d" }), q("own-365d", "main", { last: "365d" }), q("own-old-since", "main", { since: "-200d" })]).then(() => setOut(r))
        }, [])
        return out ? <pre id="out" data-done="1">{JSON.stringify(out)}</pre> : <p>querying</p>
      }`)
    const r = await results()
    measurements.bridge = r
    expect(r["own-7d"]).toBe('ok {"last":"7d"}')
    expect(r["other-input"]).toMatch(/^refused: input "secret" is not one of this widget's sources/)
    expect(r["own-365d"]).toMatch(/^refused: range\.last is longer than 90d/)
    expect(r["own-old-since"]).toMatch(/^refused: range reaches further back than 90d/)
    expect(external.requests).toEqual([])
  })
})
