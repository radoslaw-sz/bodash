import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { builtWithFits, sdkSatisfies } from "@bodash/core"
import { DEFAULT_IMAGE_ORG } from "./install-files"

/**
 * A BoDash project (`bodash new`): the folder that runs the user's BoDash (docker-compose.yml + .env) and
 * holds their own connectors (built against @bodash-app/sdk, loaded by the official image at start-up — no
 * image build) and their sandbox blocks in git. Pure functions: the files the
 * CLI writes and the checks it makes, tested without Docker.
 */

export const PROJECT_MANIFEST = "bodash.ext.json"
/** Where `bodash deploy` puts the bundle the instance loads (mounted at /app/extensions), and `bodash dev` its own. */
export const EXT_OUT = ".bodash/ext"
export const DEV_EXT_OUT = ".bodash/dev-ext"
export const DEV_DATA = ".bodash-dev"
export const SANDBOX_DIR = "sandbox-blocks"
export const DEFAULT_DEV_PORT = 3100
/** The image label with the SDK an image provides (Dockerfile, set by the release). */
export const SDK_LABEL = "org.bodash.sdk"

const SEGMENT = /^[a-z0-9][a-z0-9-]*$/

export function checkNamespace(ns: string): string {
  if (!SEGMENT.test(ns)) throw new Error(`"${ns}" is not a namespace: lowercase letters, digits and dashes, e.g. "acme"`)
  return ns
}

const ADJECTIVES = ["amber", "brave", "bright", "calm", "clever", "cosmic", "crisp", "eager", "fancy", "gentle", "glad", "golden", "happy", "humble", "jolly", "keen", "kind", "lively", "lucky", "mellow", "merry", "mighty", "nimble", "proud", "quick", "quiet", "rapid", "shiny", "silent", "solid", "sunny", "swift", "tidy", "vivid", "warm", "wise"]
const NOUNS = ["badger", "beacon", "cedar", "comet", "coral", "falcon", "fern", "harbor", "heron", "lantern", "maple", "meadow", "otter", "panda", "pebble", "pine", "quartz", "raven", "river", "robin", "sparrow", "spruce", "summit", "thistle", "tiger", "walrus", "willow", "wren"]

/** A readable default namespace when the user types none, e.g. `calm-otter` (two words, like GitHub's repository names). */
export function randomNamespace(random: () => number = Math.random): string {
  const pick = (list: string[]) => list[Math.floor(random() * list.length) % list.length]!
  return `${pick(ADJECTIVES)}-${pick(NOUNS)}`
}

export interface Project {
  dir: string
  namespace: string
  sdk: string
}

/** The project in `dir` (its bodash.ext.json), or undefined when `dir` is not one. */
export function readProject(dir: string): Project | undefined {
  const file = path.join(dir, PROJECT_MANIFEST)
  if (!existsSync(file)) return undefined
  const raw = JSON.parse(readFileSync(file, "utf8")) as { namespace?: unknown; sdk?: unknown }
  if (typeof raw.namespace !== "string" || typeof raw.sdk !== "string") throw new Error(`${file}: "namespace" and "sdk" are required`)
  return { dir, namespace: raw.namespace, sdk: raw.sdk }
}

const sdkMajor = (sdkVersion: string) => sdkVersion.split(".")[0]!

export const renderExtManifest = (namespace: string, sdkVersion: string) => `${JSON.stringify({ namespace, sdk: `^${sdkMajor(sdkVersion)}` }, null, 2)}\n`

/** The CLI is a dev dependency of the project: its version is the BoDash version the project runs (`bodash upgrade` follows it). */
export function renderProjectPackageJson(namespace: string, o: { sdkVersion: string; cliVersion: string }): string {
  const cli = o.cliVersion === "dev" ? "*" : `^${o.cliVersion}`
  const pkg = {
    name: `bodash-extension-${namespace}`,
    private: true,
    type: "module",
    scripts: { test: "vitest run", typecheck: "tsc --noEmit", dev: "bodash dev", deploy: "bodash deploy" },
    dependencies: { "@bodash-app/sdk": `^${o.sdkVersion}` },
    // vitest ~4.0: from 4.1 vitest makes vite a required peer, and npm 10 (Node 20 and 22) fails on it with
    // "Cannot read properties of null (reading 'edgesOut')" — `npm install` in a new project would stop.
    devDependencies: { "@bodash-app/cli": cli, "@types/node": "^20", typescript: "^5", vitest: "~4.0.18" },
  }
  return `${JSON.stringify(pkg, null, 2)}\n`
}

export const renderTsconfig = () =>
  `${JSON.stringify(
    {
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        strict: true,
        noEmit: true,
        // The SDK's types mention React (catalog blocks) — not needed for connectors.
        skipLibCheck: true,
        types: ["node"],
      },
      include: ["connectors"],
    },
    null,
    2,
  )}\n`

export const renderGitignore = () => `# Secrets: never in git (back .env up separately from the database dumps).
.env
backups/
# Built by \`bodash deploy\` / \`bodash dev\`, and the dev instance's data.
.bodash/
${DEV_DATA}/
node_modules/
`

/**
 * `app` = the instance (official image + the bundle `bodash deploy` builds); `dev` (compose profile)
 * = a throw-away second instance for `bodash dev`: files store, NO sign-in, published on loopback only.
 */
export function renderProjectCompose(port: number): string {
  return `# Written by \`bodash new\`. Ports are published on loopback only: put a TLS reverse proxy
# in front of \`app\` before you change that. Never do that for \`dev\`: it runs without sign-in.
services:
  app:
    image: ghcr.io/\${BODASH_IMAGE_ORG:-${DEFAULT_IMAGE_ORG}}/bodash:\${BODASH_VERSION:-latest}
    restart: unless-stopped
    env_file: .env
    environment:
      BODASH_DATABASE_URL: postgres://bodash:\${PG_PASSWORD}@db:5432/bodash
    # Your connectors, as \`bodash deploy\` built them (read at start-up).
    volumes: ["./${EXT_OUT}:/app/extensions:ro"]
    ports: ["127.0.0.1:${port}:3000"]
    depends_on:
      db: { condition: service_healthy }

  db:
    image: postgres:16
    restart: unless-stopped
    environment:
      POSTGRES_USER: bodash
      POSTGRES_PASSWORD: \${PG_PASSWORD}
      POSTGRES_DB: bodash
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U bodash"]
      interval: 5s
      timeout: 3s
      retries: 10

  # \`bodash dev\`: your connectors as you edit them, on data of its own (${DEV_DATA}/). No sign-in, so loopback only.
  dev:
    profiles: [dev]
    image: ghcr.io/\${BODASH_IMAGE_ORG:-${DEFAULT_IMAGE_ORG}}/bodash:\${BODASH_VERSION:-latest}
    user: "\${BODASH_DEV_UID:-1001}:\${BODASH_DEV_GID:-1001}"
    environment:
      BODASH_AUTH: disabled
      # Optional: connections for dev without its form, as JSON in .env (BODASH_DEV_CONNECTIONS=[{ "id", "connector", "credentials" }]).
      BODASH_CONNECTIONS: \${BODASH_DEV_CONNECTIONS:-}
      BODASH_DATA_DIR: /data
      BODASH_TELEMETRY: "0"
      # The first live fetch of each resource is also checked strictly: get_resource_data names every record that does not fit its kind.
      BODASH_DATA_CHECK: strict
    volumes: ["./${DEV_EXT_OUT}:/app/extensions:ro", "./${DEV_DATA}:/data"]
    ports: ["127.0.0.1:\${BODASH_DEV_PORT:-${DEFAULT_DEV_PORT}}:3000"]

volumes:
  pgdata: {}
`
}

/** For the user's AI agent: what this repository is and the rules a connector keeps. */
export function renderProjectAgents(namespace: string): string {
  return `# BoDash project \`${namespace}\`

This folder runs **your BoDash** (docker-compose.yml + .env, from the official image) and holds
**your own extension**: connectors under the namespace \`${namespace}\`, and sandbox blocks kept in git.
The instance loads the connectors at start-up — there is no image to build.

## Layout
- \`bodash.ext.json\` — namespace and the SDK range.
- \`connectors/<name>.ts\` — \`export default defineConnector({ manifest: { id: "${namespace}.<name>", … }, fetch })\`,
  one file per connector; its other modules and tests go in \`connectors/<name>/\`.
- \`connectors/<name>/recordings/<resource>.json\` — raw API responses (anonymised) each resource's live fetch is checked against.
- \`${SANDBOX_DIR}/<id>/block.tsx\` + \`block.json\` — sandbox blocks (\`bodash blocks pull\` writes them from the instance).

## Rules
- Import BoDash only from \`@bodash-app/sdk\` (and \`@bodash-app/sdk/testing\` in tests) — never \`@bodash/*\`.
- Reach the network only through \`ctx.http\` — not \`fetch\`, \`node:http(s)\`, \`net\`, \`tls\`, \`WebSocket\`, nor a
  dependency that uses them: \`bodash deploy\` refuses such a bundle.
- Ids carry the namespace: connectors \`${namespace}.<name>\`, dimensions \`${namespace}.<name>:<dim>\`, templates \`${namespace}-…\`,
  entity kinds a connector declares (\`manifest.entities\`) \`${namespace}.<name>\`.
- Records match their entity kind exactly (declared fields only, dates ISO 8601 with a zone): \`bodash deploy\` replays each
  resource's recording through its live fetch and refuses the bundle when a record does not fit.
- Never put credentials in code or files: the user enters them in BoDash (Connections).
- New connector: \`get_prompt('build-connector', { id: '${namespace}.<name>' })\` from the bodash MCP server
  (BoDash offers it for each connector a scan proposes).

## Commands
- \`npm test\` — the connectors' tests (each has \`describeConnectorSources(import.meta.dirname)\` and
  \`describeConnectorData(connector, import.meta.dirname)\`).
- \`npx bodash deploy\` — install (first time), tests, bundle, restart the instance, report whether the extension is active.
  This is how a connector reaches the user's BoDash, with their scanned repositories: run it after every change.
- \`npx bodash dev\` — optional: a separate scratch instance on http://127.0.0.1:${DEFAULT_DEV_PORT} (its own empty data,
  no repositories) that reloads the connectors as you edit. Never the place to check a connector for the user.
- \`npx bodash blocks pull\` — save the instance's sandbox blocks into \`${SANDBOX_DIR}/\`.
- \`npx bodash upgrade\` — move the instance to the BoDash version of the installed \`@bodash-app/cli\`.
`
}

/**
 * Every file `bodash new` writes into a new project (not .env, which holds secrets). No .mcp.json: `new`
 * registers the MCP server for every repository (user scope), this one included.
 */
export function projectSkeleton(namespace: string, o: { sdkVersion: string; cliVersion: string; port: number }): Record<string, string> {
  return {
    [PROJECT_MANIFEST]: renderExtManifest(namespace, o.sdkVersion),
    "package.json": renderProjectPackageJson(namespace, o),
    "tsconfig.json": renderTsconfig(),
    ".gitignore": renderGitignore(),
    "docker-compose.yml": renderProjectCompose(o.port),
    "AGENTS.md": renderProjectAgents(namespace),
    "CLAUDE.md": "@AGENTS.md\n",
  }
}

/** `bodash deploy --image`: the official image + the bundle, for an instance on another host (no Next.js build). */
export function renderDeployDockerfile(o: { org?: string; version: string }): string {
  return `# Written by \`bodash deploy --image\`: the official image with your connectors in it.
FROM ghcr.io/${o.org || DEFAULT_IMAGE_ORG}/bodash:${o.version}
COPY ext/ /app/extensions/
`
}

/**
 * Can the image (its SDK label) run this project? The project's range must accept the image's SDK, and
 * the SDK the bundle is built with (the installed @bodash-app/sdk) must not be newer than the image's.
 * An image without the label predates runtime extensions. `true`, or why not.
 */
export function sdkCompatible(o: { range: string; installed?: string; image: string | undefined }): true | string {
  if (!o.image) return "this image does not load a BoDash project's connectors (it predates runtime extensions: no org.bodash.sdk label)"
  let ok: boolean
  try {
    ok = sdkSatisfies(o.range, o.image)
  } catch (e) {
    return `bodash.ext.json: ${(e as Error).message}`
  }
  if (!ok) return `bodash.ext.json asks for SDK ${o.range}, this image provides ${o.image}`
  if (o.installed) {
    if (builtWithFits(o.installed, o.image) !== true)
      return `your @bodash-app/sdk is ${o.installed}, this image provides SDK ${o.image}: use an image with SDK ≥ ${o.installed} (same major), or install @bodash-app/sdk@${o.image}`
  }
  return true
}

// ---- sandbox blocks in git ------------------------------------------------------------------

/** What a sandbox block is, as saved (POST /api/sandbox-blocks) — without the id (the folder name) and the code (block.tsx). */
export interface SandboxBlockFile {
  title: string
  description: string
  props: Record<string, unknown>
  inputs: Record<string, unknown>
  fieldRefs: unknown[]
  examples: unknown[]
}

export interface SandboxBlockSource extends SandboxBlockFile {
  id: string
  code: string
}

/** The fields the Portal stores, with its defaults — so a file and the saved version compare equal when they are. */
export function normalizeSandboxBlock(b: Partial<SandboxBlockSource> & { id: string; code: string }): SandboxBlockSource {
  return {
    id: b.id,
    title: b.title ?? "",
    description: b.description ?? "",
    code: b.code,
    props: b.props ?? { type: "object", properties: {} },
    inputs: b.inputs ?? {},
    fieldRefs: b.fieldRefs ?? [],
    examples: b.examples ?? [],
  }
}

/** JSON with sorted keys: equal blocks give equal strings, whatever order the keys came in. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : v,
  )
}

/** Equal when only the code's trailing whitespace differs (files end with a newline, the saved code may not). */
export function sameSandboxBlock(a: SandboxBlockSource, b: SandboxBlockSource): boolean {
  const key = (x: SandboxBlockSource) => {
    const n = normalizeSandboxBlock(x)
    return canonicalJson({ ...n, code: n.code.trimEnd() })
  }
  return key(a) === key(b)
}

/** block.json + block.tsx for one saved block. */
export function sandboxBlockFiles(b: SandboxBlockSource): { json: string; code: string } {
  const { id: _id, code, ...rest } = normalizeSandboxBlock(b)
  return { json: `${JSON.stringify(rest, null, 2)}\n`, code: code.endsWith("\n") ? code : `${code}\n` }
}
