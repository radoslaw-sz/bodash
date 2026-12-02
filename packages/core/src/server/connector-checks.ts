import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { expect, it } from "vitest"

/**
 * A connector reaches the network only through `ctx.http` (per-connection
 * cache, rate limit, request budget and the SSRF guard — docs/SCOPE.md). The
 * global `fetch`, `node:http(s)` or `XMLHttpRequest` would bypass all of it.
 * Returns the files in `srcDir` that do (tests are skipped).
 */
export function connectorNetworkBypasses(srcDir: string): string[] {
  const call = /(?:\bawait|\breturn|=|\(|,|\?|:|&&|\|\||!)\s*fetch\s*\(/
  const other = /globalThis\s*\.\s*fetch|\bXMLHttpRequest\b|\bWebSocket\b|from\s+["'](?:node:)?(?:https?|net|tls|dgram|http2)["']|\bimport\s*\(\s*["'](?:node:)?(?:https?|net|tls)["']|\brequire\s*\(\s*["'](?:node:)?(?:https?|net|tls)["']/
  return readdirSync(srcDir)
    .filter((f) => /\.[cm]?[jt]sx?$/.test(f) && !/\.test\./.test(f))
    .filter((f) => {
      const text = readFileSync(path.join(srcDir, f), "utf8").replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, "$1")
      return call.test(text) || other.test(text)
    })
}

/**
 * A connector imports BoDash only through `@bodash/sdk` (the versioned contract), never the Portal's internal
 * packages — so the SDK cannot lack anything a real connector needs, and a connector cannot break when the
 * internals change. Returns `file: specifier` for each internal import (tests are skipped).
 */
export function connectorInternalImports(srcDir: string): string[] {
  const out: string[] = []
  for (const f of readdirSync(srcDir).filter((f) => /\.[cm]?[jt]sx?$/.test(f) && !/\.test\./.test(f))) {
    for (const m of readFileSync(path.join(srcDir, f), "utf8").matchAll(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*["'](@bodash\/[^"']+)["']/g))
      if (m[1] !== "@bodash/sdk" && !m[1]!.startsWith("@bodash/sdk/")) out.push(`${f}: ${m[1]}`)
  }
  return out
}

/** Put in a connector's test: `describeConnectorSources(import.meta.dirname)`. */
export function describeConnectorSources(srcDir: string) {
  it("reaches the network only through ctx.http", () => {
    expect(connectorNetworkBypasses(srcDir), "these files use the network directly").toEqual([])
  })
  it("imports BoDash only through @bodash/sdk", () => {
    expect(connectorInternalImports(srcDir), "import these from @bodash/sdk instead").toEqual([])
  })
}
