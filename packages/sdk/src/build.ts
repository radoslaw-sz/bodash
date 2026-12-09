/**
 * `@bodash-app/sdk/build`: turns a BoDash project into what an instance loads at start-up
 * (docs/DEPLOY.md › Extensions) — no image build:
 *
 *   <project>/bodash.ext.json      { "namespace": "acme", "sdk": "^1" }
 *   <project>/connectors/*.ts      export default defineConnector(...) — one file per connector;
 *                                  its other modules in connectors/<name>/
 *   → <outDir>/extension.cjs       every connector, with everything it imports except Node's own modules
 *   → <outDir>/bodash.ext.json     + "builtWith": the SDK version inside the bundle
 *
 * Refused before anything is written: a source that uses the network directly or imports BoDash's
 * internals, and a bundle that (through any dependency) reaches Node's network modules, the global
 * fetch, XMLHttpRequest or WebSocket. A connector reaches the network only through `ctx.http`.
 * Also refused: entity kinds the connectors declare that do not fit (`checkConnectorEntities`), and
 * data that does not match its kind — each resource's live fetch over its recording
 * (`connectors/<name>/recordings/<resource>.json`, replayed through `ctx.http`) and its mocks, checked
 * strictly. Recordings that look like they hold real emails or tokens are warnings.
 * Lives in the SDK so the bundle matches the SDK the project is written against; the CLI
 * (`bodash deploy`, `bodash dev`) calls it from the project's own node_modules.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { checkConnectorEntities, entityKinds, type Connector } from "@bodash/core"
import { checkConnectorData, scanRecordingSecrets } from "@bodash/core/connector-data"
import { NETWORK_MODULES, connectorInternalImports, connectorNetworkBypasses, sourceFiles, usesNetworkDirectly } from "@bodash/core/connector-scan"
import { SDK_VERSION } from "./version"

export const EXT_MANIFEST = "bodash.ext.json"
export const EXT_BUNDLE = "extension.cjs"
const SEGMENT = /^[a-z0-9][a-z0-9-]*$/

export interface ExtensionManifestFile {
  namespace: string
  sdk: string
  /** The SDK version the bundle was built with (written by buildExtension). */
  builtWith?: string
}

export interface BuildExtensionResult {
  outDir: string
  manifest: Required<ExtensionManifestFile>
  /** The connector ids the bundle exports (it is loaded once to check). */
  connectors: string[]
  bytes: number
  /** Worth a look, not blocking: recordings that seem to hold real emails or tokens, responses never requested. */
  warnings: string[]
}

/** What is wrong with a project, all at once (a list the user and their AI can fix in one go). */
export class ExtensionBuildError extends Error {
  constructor(readonly problems: string[]) {
    super(`The extension cannot be built:\n${problems.map((p) => `  - ${p}`).join("\n")}`)
    this.name = "ExtensionBuildError"
  }
}

export function readExtensionManifest(projectDir: string): ExtensionManifestFile {
  const file = path.join(projectDir, EXT_MANIFEST)
  if (!existsSync(file)) throw new ExtensionBuildError([`${EXT_MANIFEST} not found in ${projectDir} (is this a BoDash project? \`npx @bodash-app/cli new <namespace>\` makes one)`])
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>
  } catch (e) {
    throw new ExtensionBuildError([`${EXT_MANIFEST} is not valid JSON: ${(e as Error).message}`])
  }
  const problems: string[] = []
  if (typeof raw.namespace !== "string" || !SEGMENT.test(raw.namespace)) problems.push(`${EXT_MANIFEST}: "namespace" must be lowercase letters, digits and dashes`)
  if (typeof raw.sdk !== "string") problems.push(`${EXT_MANIFEST}: "sdk" must be a version range such as "^1"`)
  if (problems.length) throw new ExtensionBuildError(problems)
  return { namespace: raw.namespace as string, sdk: raw.sdk as string }
}

/** connectors/*.ts (not tests): one connector each, as in a checkout's extension. */
export function connectorEntries(projectDir: string): string[] {
  const dir = path.join(projectDir, "connectors")
  if (!existsSync(dir)) return []
  return sourceFiles(dir).filter((f) => /\.ts$/.test(f))
}

const networkModule = new RegExp(`^(?:node:)?(?:${NETWORK_MODULES.join("|")})(?:/.*)?$`)

/**
 * Builds the project in `projectDir` into `outDir` (default `<project>/.bodash/ext`). Throws
 * ExtensionBuildError with every problem found; writes nothing then.
 */
export async function buildExtension(projectDir: string, outDir: string = path.join(projectDir, ".bodash", "ext")): Promise<BuildExtensionResult> {
  projectDir = path.resolve(projectDir)
  outDir = path.resolve(outDir)
  const manifest = readExtensionManifest(projectDir)
  const entries = connectorEntries(projectDir)
  const connectorsDir = path.join(projectDir, "connectors")
  if (!entries.length) throw new ExtensionBuildError(["no connectors: add connectors/<name>.ts with `export default defineConnector(...)`"])

  const problems = [
    ...connectorNetworkBypasses(connectorsDir, true).map((f) => `connectors/${f}: uses the network directly — use ctx.http (it carries the cache, rate limit, budget and SSRF guard)`),
    ...connectorInternalImports(connectorsDir, true).map((f) => `connectors/${f.replace(": ", " imports ")} — import from @bodash-app/sdk only`),
  ]
  if (problems.length) throw new ExtensionBuildError(problems)

  const { build } = await import("esbuild")
  const blocked: string[] = []
  const entry = [
    ...entries.map((f, i) => `import c${i} from ${JSON.stringify(`./connectors/${f}`)}`),
    `export const connectors = [${entries.map((_, i) => `c${i}`).join(", ")}]`,
  ].join("\n")
  const result = await build({
    stdin: { contents: entry, resolveDir: projectDir, sourcefile: "bodash-extension-entry.ts", loader: "ts" },
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
    write: false,
    logLevel: "silent",
    legalComments: "none",
    plugins: [
      {
        name: "bodash-no-network",
        setup(b) {
          // Through any dependency: Node's network modules would bypass ctx.http.
          b.onResolve({ filter: networkModule }, (args) => {
            blocked.push(`${path.relative(projectDir, args.importer) || args.importer} imports "${args.path}" — connectors reach the network only through ctx.http`)
            return { path: args.path, external: true }
          })
        },
      },
    ],
  }).catch((e: { errors?: { text: string; location?: { file: string; line: number } | null }[] }) => {
    throw new ExtensionBuildError((e.errors ?? [{ text: String(e) }]).map((x) => (x.location ? `${x.location.file}:${x.location.line}: ${x.text}` : x.text)))
  })
  if (blocked.length) throw new ExtensionBuildError([...new Set(blocked)])
  const code = result.outputFiles[0]!.text
  if (usesNetworkDirectly(code))
    throw new ExtensionBuildError(["the bundle uses the global fetch, XMLHttpRequest or WebSocket (a dependency of a connector?) — connectors reach the network only through ctx.http"])

  // Write next to the target, check it loads, then swap in: a failed build leaves the deployed one as it was.
  mkdirSync(outDir, { recursive: true })
  const tmp = path.join(outDir, `.${EXT_BUNDLE}.${process.pid}.tmp.cjs`)
  writeFileSync(tmp, code)
  let ids: string[]
  const warnings: string[] = []
  try {
    const loaded = loadedConnectors(tmp, manifest.namespace)
    ids = loaded.map((c) => c.manifest.id)
    warnings.push(...(await checkData(loaded, entries, connectorsDir, manifest.namespace)))
  } catch (e) {
    rmSync(tmp, { force: true })
    throw e
  }
  const out = { namespace: manifest.namespace, sdk: manifest.sdk, builtWith: SDK_VERSION }
  renameSync(tmp, path.join(outDir, EXT_BUNDLE))
  writeFileSync(path.join(outDir, EXT_MANIFEST), `${JSON.stringify(out, null, 2)}\n`)
  return { outDir, manifest: out, connectors: ids, bytes: Buffer.byteLength(code), warnings }
}

/**
 * The connectors' entity kinds and data, as the instance will see them: declarations (names, fields, limits), then
 * every resource's live fetch over its recording and its mocks, strictly. `entries[i]` is the file of connector i
 * (`resend.ts` → recordings in `connectors/resend/recordings/`). Returns the warnings; throws with every problem.
 */
async function checkData(connectors: Connector[], entries: string[], connectorsDir: string, namespace: string): Promise<string[]> {
  const kindErrors = checkConnectorEntities(connectors, namespace)
  if (kindErrors.length) throw new ExtensionBuildError(kindErrors)
  const kinds = entityKinds(connectors)
  const problems: string[] = []
  const warnings: string[] = []
  for (const [i, c] of connectors.entries()) {
    const dir = path.join(connectorsDir, entries[i]!.replace(/\.ts$/, ""))
    const report = await checkConnectorData(c, dir, { kinds })
    problems.push(...report.errors)
    warnings.push(...report.warnings, ...scanRecordingSecrets(dir).map((w) => `connectors/${path.relative(connectorsDir, dir)}/${w}`))
  }
  if (problems.length) throw new ExtensionBuildError(problems)
  return warnings
}

/** Loads the bundle once, as the instance will, and checks what it exports. */
function loadedConnectors(file: string, namespace: string): Connector[] {
  const req = createRequire(file)
  let mod: { connectors?: unknown }
  try {
    mod = req(file) as { connectors?: unknown }
  } catch (e) {
    throw new ExtensionBuildError([`the bundle fails when loaded: ${(e as Error).message}`])
  } finally {
    delete req.cache[file]
  }
  const list = Array.isArray(mod.connectors) ? mod.connectors : []
  const problems: string[] = []
  list.forEach((c, i) => {
    const id = (c as { manifest?: { id?: unknown } })?.manifest?.id
    if (typeof id !== "string" || typeof (c as { fetch?: unknown }).fetch !== "function") {
      problems.push(`connector #${i + 1} is not a connector: its file must \`export default defineConnector({ manifest, fetch })\``)
      return
    }
    if (!id.startsWith(`${namespace}.`)) problems.push(`connector "${id}" must be named "${namespace}.<name>" (the namespace in ${EXT_MANIFEST})`)
  })
  if (problems.length) throw new ExtensionBuildError(problems)
  return list as Connector[]
}
