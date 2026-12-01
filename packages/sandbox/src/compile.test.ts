import { blockCssInput } from "../dist/runtime.mjs"
import { describe, expect, it } from "vitest"
import { compileSandboxBlock } from "./compile"
import { buildFrameHtml, frameCsp, runtimeAssets } from "./frame"

const compile = (code: string) => compileSandboxBlock(code, { blockCssInput })

const OK = `
import { useState } from "react"
import { Card } from "@bodash/ui/components/card"
import { timeAgo } from "@bodash/sandbox"
export default function Block({ inputs }) {
  const [n] = useState(0)
  const rows = inputs.main?.rows ?? []
  return <Card className="grid grid-cols-[repeat(7,minmax(0,1fr))] bg-success/10 p-3">{rows.length + n} {timeAgo("2026-01-01")}</Card>
}`

describe("compileSandboxBlock", () => {
  it("compiles a block, maps allowed imports to the runtime and hashes the script", async () => {
    const r = await compile(OK)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.compiled.js).toContain("__bodash.modules.react")
    expect(r.compiled.js).toContain('__bodash.modules["@bodash/ui/components/card"]')
    expect(r.compiled.js).toContain("__bodash.define(")
    expect(r.compiled.sha256).toMatch(/^[A-Za-z0-9+/]+=*$/)
  })

  it("compiles the Tailwind classes the code uses", async () => {
    const r = await compile(OK)
    if (!r.ok) throw new Error(r.errors.join())
    expect(r.compiled.css).toContain(".p-3")
    expect(r.compiled.css).toContain("grid-cols-\\[repeat\\(7\\,minmax\\(0\\,1fr\\)\\)\\]")
    expect(r.compiled.css).toContain("bg-success\\/10")
    expect(r.compiled.css).not.toContain(":root{") // theme values come from the runtime
  })

  it("rejects imports outside the allowed list, with the line", async () => {
    const r = await compile(`import _ from "lodash"\nimport { x } from "./other"\nexport default () => _(x)`)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.errors[0]).toMatch(/^block\.tsx:1:\d+: import "lodash" is not allowed/)
    expect(r.errors[1]).toMatch(/^block\.tsx:2:\d+: import "\.\/other" is not allowed/)
  })

  it("rejects require() of other modules too", async () => {
    const r = await compile(`const fs = require("node:fs")\nexport default () => null`)
    expect(r.ok).toBe(false)
  })

  it("reports syntax errors with line and column", async () => {
    const r = await compile(`export default function B() {\n  return <div>\n}`)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors[0]).toMatch(/^block\.tsx:3:/)
  })

  it("needs a default export and keeps __bodash names reserved", async () => {
    expect((await compile(`export const A = 1`)).ok).toBe(false)
    expect((await compile(`const __bodash_g = () => {}\nexport default () => null`)).ok).toBe(false)
  })

  it("puts a guard into every loop", async () => {
    const r = await compile(`export default function B() { let i = 0; while (true) i++; for (;;) { i-- } do i++; while (i); for (const x of [1]) i += x; return null }`)
    if (!r.ok) throw new Error(r.errors.join())
    expect(r.compiled.js.match(/__bodash_g\(\)/g)!.length).toBeGreaterThanOrEqual(4)
  })

  it("stops a loop that runs too long", async () => {
    const r = await compile(`export default function B() { while (true) {} }`)
    if (!r.ok) throw new Error(r.errors.join())
    let defined: unknown
    let t = 0
    const now = () => (t += 0.5) // fake clock: 0.5 ms per check
    const g = globalThis as Record<string, unknown>
    let calls = 0
    let start = 0
    g.__bodash = {
      modules: {},
      guard() {
        if ((++calls & 1023) !== 0) return
        if (!start) start = now()
        else if (now() - start > 1000) throw new Error("loop guard")
      },
      define: (c: unknown) => (defined = c),
    }
    new Function(r.compiled.js)()
    expect(() => (defined as () => void)()).toThrow("loop guard")
    delete g.__bodash
  })

  it("never emits a closing script tag; rejects code over the limit", async () => {
    // esbuild escapes it inside strings; the document keeps one script element
    const tag = await compile(`export default () => "</script><script>alert(1)</script>"`)
    expect(tag.ok && !/<\/script/i.test(tag.compiled.js)).toBe(true)
    expect((await compile(`export default () => null\n//${"x".repeat(70_000)}`)).ok).toBe(false)
  })
})

describe("frame document", () => {
  const assets = runtimeAssets("http://localhost:3000", "abc123")
  it("allows the runtime by exact URL and the block by hash, nothing else", () => {
    const csp = frameCsp(assets, { sha256: "SHA" })
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain("script-src http://localhost:3000/sandbox/runtime.abc123.js 'sha256-SHA'")
    expect(csp).toContain("connect-src 'none'")
    expect(csp).not.toContain("unsafe-eval")
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/)
  })
  it("refuses runtime URLs that are not plain http(s) paths", () => {
    expect(() => frameCsp({ ...assets, runtimeJsUrl: "javascript:alert(1)" }, { sha256: "x" })).toThrow()
    expect(() => frameCsp({ ...assets, runtimeJsUrl: "http://x/a.js; script-src *" }, { sha256: "x" })).toThrow()
  })
  it("puts the CSP before any script", () => {
    const html = buildFrameHtml(assets, { js: "1", css: "", sha256: "x" })
    expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("<script"))
  })
})
