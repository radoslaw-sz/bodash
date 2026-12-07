import "server-only"
import { createHash } from "node:crypto"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import type { Connector, LoadedExtension } from "@bodash/core"

/**
 * A BoDash project's extension, loaded at start-up (docs/DEPLOY.md › Extensions): `bodash deploy`
 * bundles the project's connectors into one file next to its manifest, in a directory mounted into
 * the official image, so adding or changing a connector needs no image build.
 *
 *   <dir>/bodash.ext.json   { "namespace": "acme", "sdk": "^1", "builtWith": "1.2.0" }
 *   <dir>/extension.cjs     module.exports = { connectors: [...] }
 *
 * Trusted code, like an extension built into the image: whoever can write to that directory on the
 * host runs code in this process. Nothing here is fatal: a bundle that cannot be read or loaded is
 * reported as switched off (Setup, /api/health) and the instance keeps running.
 */
export const ENV_EXTENSIONS_PATH = "BODASH_EXTENSIONS_PATH"
/** Where the project's compose mounts the bundle when BODASH_EXTENSIONS_PATH is not set. */
export const DEFAULT_EXTENSIONS_PATH = "/app/extensions"
export const EXT_MANIFEST = "bodash.ext.json"
export const EXT_BUNDLE = "extension.cjs"

export function runtimeExtensionsDir(env: Record<string, string | undefined> = process.env): string | undefined {
  const dir = env[ENV_EXTENSIONS_PATH]?.trim()
  if (dir) return path.resolve(dir)
  return fs.existsSync(path.join(DEFAULT_EXTENSIONS_PATH, EXT_MANIFEST)) ? DEFAULT_EXTENSIONS_PATH : undefined
}

/** Loads a CommonJS file at run time, outside the Portal's bundle (the bundler must not follow it). */
function requireFile(file: string): unknown {
  const req = createRequire(import.meta.url)
  return req(/* turbopackIgnore: true */ /* webpackIgnore: true */ file)
}

const isConnector = (c: unknown): c is Connector =>
  typeof c === "object" && c !== null && typeof (c as Connector).fetch === "function" && typeof (c as Connector).manifest?.id === "string"

/** The extension in `dir`, as one entry (switched off with `error` when it cannot be read); none without a directory. */
export function loadRuntimeExtensions(dir: string | undefined = runtimeExtensionsDir(), load: (file: string) => unknown = requireFile): LoadedExtension[] {
  if (!dir) return []
  const manifestPath = path.join(dir, EXT_MANIFEST)
  const fallback = path.basename(dir)
  if (!fs.existsSync(manifestPath)) {
    console.error(`[bodash] ${ENV_EXTENSIONS_PATH}=${dir}: no ${EXT_MANIFEST} there, no extension loaded`)
    return []
  }
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Record<string, unknown>
  } catch (e) {
    return [failed(fallback, "*", `${EXT_MANIFEST} is not valid JSON: ${(e as Error).message}`)]
  }
  const namespace = typeof raw.namespace === "string" ? raw.namespace : fallback
  const sdk = typeof raw.sdk === "string" ? raw.sdk : "*"
  const builtWith = typeof raw.builtWith === "string" ? raw.builtWith : undefined
  const base = { manifest: { namespace, sdk }, source: "runtime" as const, ...(builtWith && { builtWith }) }
  if (typeof raw.namespace !== "string") return [failed(namespace, sdk, `${EXT_MANIFEST}: "namespace" is missing`)]
  if (typeof raw.sdk !== "string") return [failed(namespace, sdk, `${EXT_MANIFEST}: "sdk" is missing`)]

  const bundle = path.join(dir, EXT_BUNDLE)
  let hash: string
  try {
    hash = createHash("sha256").update(fs.readFileSync(bundle)).digest("hex").slice(0, 12)
  } catch (e) {
    return [{ ...base, connectors: [], blocks: [], error: `cannot read ${EXT_BUNDLE}: ${(e as Error).message}` }]
  }
  let mod: unknown
  try {
    mod = load(bundle)
  } catch (e) {
    return [{ ...base, hash, connectors: [], blocks: [], error: `cannot load ${EXT_BUNDLE}: ${(e as Error).message}` }]
  }
  const exported = ((mod as { default?: unknown })?.default ?? mod) as { connectors?: unknown; blocks?: unknown }
  const connectors = Array.isArray(exported?.connectors) ? exported.connectors : []
  const blocks = Array.isArray(exported?.blocks) ? (exported.blocks as LoadedExtension["blocks"]) : []
  const bad = connectors.findIndex((c) => !isConnector(c))
  if (bad >= 0) return [{ ...base, hash, connectors: [], blocks, error: `${EXT_BUNDLE}: connector #${bad + 1} is not a connector (defineConnector({ manifest, fetch }))` }]
  return [{ ...base, hash, connectors: connectors as Connector[], blocks }]
}

const failed = (namespace: string, sdk: string, error: string): LoadedExtension => ({ manifest: { namespace, sdk }, source: "runtime", connectors: [], blocks: [], error })
