import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"

/**
 * The source rules every connector keeps, as plain functions (no test runner): the tests use
 * them through `describeConnectorSources`, and `buildExtension` (`@bodash-app/sdk/build`) runs them
 * before it bundles a BoDash project.
 *
 * A connector reaches the network only through `ctx.http` (per-connection cache, rate limit,
 * request budget and the SSRF guard — docs/SCOPE.md). The global `fetch`, `node:http(s)`,
 * `XMLHttpRequest` or `WebSocket` would bypass all of it.
 */
const SOURCE = /\.[cm]?[jt]sx?$/
const isSource = (f: string) => SOURCE.test(f) && !/\.test\./.test(f)
const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, "$1")

const FETCH_CALL = /(?:\bawait|\breturn|=>?|\(|,|\?|:|&&|\|\||!)\s*fetch\s*\(/
const GLOBAL_NETWORK = /globalThis\s*\.\s*fetch|\bXMLHttpRequest\b|\bWebSocket\b/
const NODE_NETWORK = /from\s+["'](?:node:)?(?:https?|net|tls|dgram|http2)["']|\bimport\s*\(\s*["'](?:node:)?(?:https?|net|tls|dgram|http2)["']|\brequire\s*\(\s*["'](?:node:)?(?:https?|net|tls|dgram|http2)["']/

/** Node's modules that open connections: a bundle that resolves one is refused. */
export const NETWORK_MODULES = ["http", "https", "net", "tls", "dgram", "http2"] as const

/** Does this source text use the network directly (global fetch, XMLHttpRequest, WebSocket, node:http(s)/net/tls…)? */
export function usesNetworkDirectly(text: string): boolean {
  const code = stripComments(text)
  return FETCH_CALL.test(code) || GLOBAL_NETWORK.test(code) || NODE_NETWORK.test(code)
}

/** The Portal's internal packages (`@bodash/*`) this text imports; the public contract is `@bodash-app/sdk`. */
export function internalImportsIn(text: string): string[] {
  return [...text.matchAll(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*["'](@bodash\/[^"']+)["']/g)].map((m) => m[1]!)
}

/** Source files (not tests) in `dir`; with `recursive`, also in its subdirectories (node_modules skipped). Paths relative to `dir`. */
export function sourceFiles(dir: string, recursive = false): string[] {
  const out: string[] = []
  const walk = (rel: string) => {
    for (const f of readdirSync(path.join(dir, rel)).sort()) {
      const r = rel ? `${rel}/${f}` : f
      if (recursive && f !== "node_modules" && statSync(path.join(dir, r)).isDirectory()) walk(r)
      else if (isSource(f)) out.push(r)
    }
  }
  walk("")
  return out
}

/** Files in `srcDir` that use the network directly (tests skipped). */
export function connectorNetworkBypasses(srcDir: string, recursive = false): string[] {
  return sourceFiles(srcDir, recursive).filter((f) => usesNetworkDirectly(readFileSync(path.join(srcDir, f), "utf8")))
}

/**
 * A connector imports BoDash only through `@bodash-app/sdk` (the versioned contract), never the Portal's internal
 * packages — so the SDK cannot lack anything a real connector needs, and a connector cannot break when the
 * internals change. Returns `file: specifier` for each internal import (tests are skipped).
 */
export function connectorInternalImports(srcDir: string, recursive = false): string[] {
  return sourceFiles(srcDir, recursive).flatMap((f) => internalImportsIn(readFileSync(path.join(srcDir, f), "utf8")).map((s) => `${f}: ${s}`))
}
