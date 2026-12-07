import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, watch, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { createPortalClient, PortalError, SDK_VERSION, type ExtensionReport } from "@bodash/core"
import { DEFAULT_IMAGE_ORG, generateSecrets, imageTag, parseEnv, publicUrl, renderEnv, setEnvVar } from "./install-files"
import { askTelemetry, backup, COMPOSE_FILE, docker, loginUrl, openBrowser, pickPort, portOf, requireDocker, requireInstance, waitHealthy, type InstallFlags } from "./install"
import {
  DEFAULT_DEV_PORT,
  DEV_DATA,
  DEV_EXT_OUT,
  EXT_OUT,
  normalizeSandboxBlock,
  projectSkeleton,
  readProject,
  SANDBOX_DIR,
  sameSandboxBlock,
  sandboxBlockFiles,
  SDK_LABEL,
  sdkCompatible,
  checkNamespace,
  type Project,
  type SandboxBlockSource,
} from "./project-files"
import { CLI_VERSION } from "./version"

/**
 * A BoDash project (docs/DEPLOY.md › Extensions): the user's own repository with their connectors and
 * sandbox blocks, next to the instance that runs them from the official image. `new` makes one; `dev`
 * runs a second instance that reloads the connectors as they change; `deploy` builds the bundle the
 * instance loads at start-up and restarts it; `blocks pull` saves the instance's sandbox blocks into git.
 */

type Portal = ReturnType<typeof createPortalClient>

/** The project in --dir or the current directory; an error that says how to make one otherwise. */
export function requireProject(f: InstallFlags): Project {
  const dir = path.resolve(f.cwd, f.dir ?? ".")
  const p = readProject(dir)
  if (!p) throw new Error(`${dir} is not a BoDash project (no bodash.ext.json). Make one with \`npx @bodash-app/cli new <namespace>\`, or pass --dir.`)
  return p
}

const envOf = (dir: string) => (existsSync(path.join(dir, ".env")) ? parseEnv(readFileSync(path.join(dir, ".env"), "utf8")) : {})

/** The instance of this project, as the CLI on this machine reaches it (loopback + the token in .env). */
function instancePortal(p: Project): Portal {
  const token = process.env.BODASH_TOKEN ?? envOf(p.dir).BODASH_TOKEN
  return createPortalClient(`http://127.0.0.1:${portOf(p.dir)}`, { token })
}

/**
 * `bodash mcp` started in a project (its .mcp.json holds no secret): BODASH_URL / BODASH_TOKEN come from
 * the project's .env, unless the environment sets them.
 */
export function projectMcpEnv(cwd: string): void {
  const p = readProject(cwd)
  if (!p || !existsSync(path.join(cwd, COMPOSE_FILE))) return
  const env = envOf(cwd)
  // An empty variable is not set: the plugin passes \`\${BODASH_URL:-}\`.
  if (!process.env.BODASH_URL?.trim()) process.env.BODASH_URL = `http://127.0.0.1:${portOf(cwd)}`
  if (env.BODASH_TOKEN && !process.env.BODASH_TOKEN?.trim()) process.env.BODASH_TOKEN = env.BODASH_TOKEN
}

function run(cmd: string, args: string[], cwd: string, what: string) {
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit", shell: process.platform === "win32" })
  if (r.error) throw new Error(`cannot run ${cmd}: ${r.error.message}`)
  if (r.status !== 0) throw new Error(`${what} failed (${cmd} ${args.join(" ")}, exit ${r.status})`)
}

/** The package manager the project uses (its lockfile), npm by default. */
function packageManager(dir: string): string {
  if (existsSync(path.join(dir, "pnpm-lock.yaml"))) return "pnpm"
  if (existsSync(path.join(dir, "yarn.lock"))) return "yarn"
  return "npm"
}

// ---- building: the project's own SDK ------------------------------------------------------------

interface SdkBuild {
  buildExtension(projectDir: string, outDir?: string): Promise<{ connectors: string[]; bytes: number; manifest: { builtWith: string } }>
  ExtensionBuildError: new (...a: never[]) => Error & { problems: string[] }
}

/** `@bodash-app/sdk/build` from the project's node_modules: the bundle carries the SDK the project is written against. */
async function projectSdk(p: Project): Promise<SdkBuild> {
  let file: string
  try {
    file = createRequire(path.join(p.dir, "package.json")).resolve("@bodash-app/sdk/build")
  } catch {
    throw new Error(`@bodash-app/sdk is not installed in ${p.dir}: run \`${packageManager(p.dir)} install\``)
  }
  return (await import(pathToFileURL(file).href)) as SdkBuild
}

/** The installed @bodash-app/sdk version (what a bundle is built with). */
function installedSdk(dir: string): string | undefined {
  try {
    return (JSON.parse(readFileSync(path.join(dir, "node_modules", "@bodash-app", "sdk", "package.json"), "utf8")) as { version?: string }).version
  } catch {
    return undefined
  }
}

async function buildInto(p: Project, out: string, log: (m: string) => void): Promise<boolean> {
  const sdk = await projectSdk(p)
  try {
    const r = await sdk.buildExtension(p.dir, path.join(p.dir, out))
    log(`✓ built ${r.connectors.join(", ")} (${Math.round(r.bytes / 1024)} KB, SDK ${r.manifest.builtWith})`)
    return true
  } catch (e) {
    if (e instanceof sdk.ExtensionBuildError) {
      log(`✗ ${e.message}`)
      return false
    }
    throw e
  }
}

const bundleHash = (dir: string) => {
  const f = path.join(dir, "extension.cjs")
  return existsSync(f) ? createHash("sha256").update(readFileSync(f)).digest("hex").slice(0, 12) : undefined
}

/** What the instance says about this project's extension (GET /api/health, signed in). */
async function reportExtension(portal: Portal, p: Project, expectedHash: string | undefined, log: (m: string) => void): Promise<boolean> {
  const res = await portal.get<{ extensions?: ExtensionReport[] }>("/api/health")
  if (!res.body.extensions && !("version" in (res.body as object))) {
    log("! cannot see the extension's status: BoDash answered without details (is BODASH_TOKEN in .env valid?)")
    return true
  }
  const r = res.body.extensions?.find((e) => e.namespace === p.namespace && e.source === "runtime")
  if (!r) {
    log(`✗ the instance did not load the extension "${p.namespace}". Does docker-compose.yml mount ./${EXT_OUT} at /app/extensions (as \`bodash new\` writes it), and does the image load runtime extensions (bodash upgrade)?`)
    return false
  }
  if (r.status === "disabled") {
    log(`✗ the instance switched the extension off: ${r.reason}`)
    return false
  }
  if (expectedHash && r.hash && r.hash !== expectedHash) log(`! the instance runs bundle ${r.hash}, not the one just built (${expectedHash}): restart it (docker compose restart app)`)
  log(`✓ ${p.namespace} is active: ${r.connectors.join(", ") || "no connectors"}${r.hash ? ` (bundle ${r.hash})` : ""}`)
  return true
}

// ---- sandbox blocks in git -------------------------------------------------------------------

function localBlocks(p: Project): SandboxBlockSource[] {
  const root = path.join(p.dir, SANDBOX_DIR)
  if (!existsSync(root)) return []
  return readdirSync(root)
    .filter((id) => statSync(path.join(root, id)).isDirectory() && existsSync(path.join(root, id, "block.json")))
    .sort()
    .map((id) => {
      const json = JSON.parse(readFileSync(path.join(root, id, "block.json"), "utf8")) as Partial<SandboxBlockSource>
      const codeFile = path.join(root, id, "block.tsx")
      if (!existsSync(codeFile)) throw new Error(`${SANDBOX_DIR}/${id}: block.tsx is missing`)
      return normalizeSandboxBlock({ ...json, id, code: readFileSync(codeFile, "utf8") })
    })
}

interface SavedSummary {
  id: string
  version: number
}

async function latestSaved(portal: Portal): Promise<Map<string, number>> {
  const res = await portal.get<{ blocks?: SavedSummary[] }>("/api/sandbox-blocks")
  if (!res.ok) throw new PortalError("cannot list sandbox blocks", res.status, res.body)
  return new Map((res.body.blocks ?? []).map((b) => [b.id, b.version]))
}

async function savedBlock(portal: Portal, id: string, version: number): Promise<SandboxBlockSource> {
  const res = await portal.get<{ block: SandboxBlockSource }>(`/api/sandbox-blocks/${encodeURIComponent(id)}/${version}`)
  if (!res.ok) throw new PortalError(`cannot read sandbox block ${id} v${version}`, res.status, res.body)
  return res.body.block
}

/**
 * Saves each block of sandbox-blocks/ whose content differs from its newest saved version (a new
 * version; numbers are the instance's own). Unchanged blocks are left alone, so running it twice adds nothing.
 */
export async function syncSandboxBlocks(p: Project, portal: Portal, log: (m: string) => void): Promise<boolean> {
  const blocks = localBlocks(p)
  if (!blocks.length) return true
  const saved = await latestSaved(portal)
  let ok = true
  for (const b of blocks) {
    const v = saved.get(b.id)
    if (v !== undefined && sameSandboxBlock(b, await savedBlock(portal, b.id, v))) {
      log(`  = ${b.id} (v${v}, unchanged)`)
      continue
    }
    const res = await portal.post<{ block?: SavedSummary; errors?: string[] }>("/api/sandbox-blocks", { ...b, author: { name: "bodash deploy" } })
    if (res.ok && res.body.block) log(`  ↑ ${b.id} → v${res.body.block.version}`)
    else {
      ok = false
      log(`  ✗ ${b.id}: ${(res.body.errors ?? [`HTTP ${res.status}`]).join("; ")}`)
    }
  }
  return ok
}

/** `bodash blocks pull`: the newest version of every sandbox block of the instance, into sandbox-blocks/<id>/. */
export async function blocksPull(f: InstallFlags) {
  const p = requireProject(f)
  const portal = instancePortal(p)
  const saved = await latestSaved(portal)
  if (!saved.size) {
    f.log("The instance has no sandbox blocks.")
    return
  }
  for (const [id, version] of saved) {
    const files = sandboxBlockFiles(await savedBlock(portal, id, version))
    const dir = path.join(p.dir, SANDBOX_DIR, id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, "block.json"), files.json)
    writeFileSync(path.join(dir, "block.tsx"), files.code)
    f.log(`✓ ${SANDBOX_DIR}/${id} (v${version})`)
  }
  f.log("Commit them: `bodash deploy` saves a changed block as a new version (another instance numbers its versions itself).")
}

// ---- new ------------------------------------------------------------------------------------

export async function newProject(f: InstallFlags, namespaceArg: string | undefined) {
  const namespace = checkNamespace(namespaceArg)
  const dir = path.resolve(f.cwd, f.dir ?? `${namespace}-bodash`)
  if (existsSync(path.join(dir, "bodash.ext.json")) || existsSync(path.join(dir, ".env"))) throw new Error(`${dir} already holds a BoDash project or instance.`)

  // Never the port of `bodash dev`, which this project starts next to it.
  const port = await pickPort(f, [DEFAULT_DEV_PORT])
  const url = (f.url ?? publicUrl(port)).replace(/\/$/, "")
  const telemetry = await askTelemetry(f)

  mkdirSync(dir, { recursive: true })
  for (const [file, text] of Object.entries(projectSkeleton(namespace, { sdkVersion: SDK_VERSION, cliVersion: CLI_VERSION, port }))) writeFileSync(path.join(dir, file), text)
  // Created here (not by Docker, which would make them root's): the bundle the instance mounts, the dev instance's.
  for (const d of ["connectors", SANDBOX_DIR, EXT_OUT, DEV_EXT_OUT, DEV_DATA]) mkdirSync(path.join(dir, d), { recursive: true })
  for (const d of ["connectors", SANDBOX_DIR]) writeFileSync(path.join(dir, d, ".gitkeep"), "")
  const secrets = generateSecrets()
  writeFileSync(path.join(dir, ".env"), renderEnv({ url, version: imageTag(CLI_VERSION), telemetry }, secrets), { mode: 0o600 })
  chmodSync(path.join(dir, ".env"), 0o600)
  f.log(`✓ BoDash project "${namespace}" in ${dir}`)
  if (!existsSync(path.join(dir, ".git")) && spawnSync("git", ["init", "-q"], { cwd: dir }).status === 0) f.log("✓ git init")

  if (f.dryRun) {
    f.log("(dry run: not installing or starting anything)")
    return
  }
  f.log("→ installing @bodash-app/sdk…")
  run("npm", ["install", "--no-audit", "--no-fund"], dir, "npm install")
  requireDocker()
  f.log("→ starting the instance (the first start pulls the images)…")
  docker(dir, ["up", "-d"])
  const local = `http://127.0.0.1:${port}`
  await waitHealthy(local, dir)
  const out = docker(dir, ["exec", "-T", "app", "bodash", "token", "create", `${os.hostname()}-${namespace}`], { capture: true })
  const token = out.split("\n").map((l) => l.trim()).filter(Boolean).pop()!
  const envPath = path.join(dir, ".env")
  writeFileSync(envPath, setEnvVar(readFileSync(envPath, "utf8"), "BODASH_TOKEN", token), { mode: 0o600 })

  const link = await loginUrl(url, secrets.authSecret)
  f.log(`
BoDash is running at ${url}
  Opening a sign-in link (valid 10 minutes, once; \`npx bodash open\` makes a new one):
    ${link}
  Admin password, for later (also in ${envPath}):
    ${secrets.adminPassword}

Next, in ${dir}:
  claude                      the MCP server is in .mcp.json (it reads the token from .env, which stays out of git)
                              → get_prompt('build-connector', { id: '${namespace}.<name>' }) writes a connector
  npx bodash dev              a second instance on http://127.0.0.1:${DEFAULT_DEV_PORT} that reloads your connectors
  npx bodash deploy           tests, bundle, restart this instance — no image to build

Back up .env separately from the database (\`npx bodash backup\`).`)
  openBrowser(link)
}

// ---- deploy ---------------------------------------------------------------------------------

export async function deploy(f: InstallFlags) {
  const p = requireProject(f)
  if (!f.skipTests && existsSync(path.join(p.dir, "package.json"))) {
    const scripts = (JSON.parse(readFileSync(path.join(p.dir, "package.json"), "utf8")) as { scripts?: Record<string, string> }).scripts
    if (scripts?.test) {
      f.log("→ tests")
      run(packageManager(p.dir), ["test"], p.dir, "the tests")
    }
  }
  f.log("→ building the extension")
  if (!(await buildInto(p, EXT_OUT, f.log))) throw new Error("nothing deployed: fix the problems above")

  if (f.image) {
    const env = envOf(p.dir)
    const { renderDeployDockerfile } = await import("./project-files")
    const ctx = path.join(p.dir, ".bodash")
    writeFileSync(path.join(ctx, "Dockerfile"), renderDeployDockerfile({ org: env.BODASH_IMAGE_ORG, version: env.BODASH_VERSION ?? "latest" }))
    const r = spawnSync("docker", ["build", "-t", f.image, "-f", path.join(ctx, "Dockerfile"), ctx], { stdio: "inherit" })
    if (r.status !== 0) throw new Error(`docker build failed (exit ${r.status})`)
    f.log(`✓ image ${f.image}: the official BoDash ${env.BODASH_VERSION ?? "latest"} with your connectors. Push it and run it where your instance lives (no volume needed).`)
    return
  }

  requireInstance(p.dir)
  requireDocker()
  f.log("→ restarting the instance")
  docker(p.dir, ["up", "-d", "app"])
  docker(p.dir, ["restart", "app"])
  const portal = instancePortal(p)
  await waitHealthy(portal.baseUrl, p.dir)
  const active = await reportExtension(portal, p, bundleHash(path.join(p.dir, EXT_OUT)), f.log)
  const synced = await syncSandboxBlocks(p, portal, f.log)
  if (!active || !synced) throw new Error("deployed, with problems (above)")
}

// ---- dev ------------------------------------------------------------------------------------

export async function dev(f: InstallFlags) {
  const p = requireProject(f)
  requireDocker()
  const port = Number(f.port ?? DEFAULT_DEV_PORT)
  for (const d of [DEV_EXT_OUT, DEV_DATA]) mkdirSync(path.join(p.dir, d), { recursive: true })
  const env = {
    BODASH_DEV_PORT: String(port),
    // The dev instance writes its data into the project folder: as you, not as the image's user.
    ...(process.getuid && { BODASH_DEV_UID: String(process.getuid()), BODASH_DEV_GID: String(process.getgid!()) }),
  }
  const compose = (args: string[]) => docker(p.dir, ["--profile", "dev", ...args], { env })
  const portal = createPortalClient(`http://127.0.0.1:${port}`)

  if (!(await buildInto(p, DEV_EXT_OUT, f.log))) {
    f.log("  (starting without your connectors until the problems are fixed)")
    rmSync(path.join(p.dir, DEV_EXT_OUT, "bodash.ext.json"), { force: true })
  }
  f.log(`→ starting the dev instance on ${portal.baseUrl} (no sign-in, loopback only; data in ${DEV_DATA}/)`)
  compose(["up", "-d", "dev"])
  await waitHealthy(portal.baseUrl, p.dir)
  await reportExtension(portal, p, bundleHash(path.join(p.dir, DEV_EXT_OUT)), f.log).catch((e: Error) => f.log(`! ${e.message}`))
  await syncSandboxBlocks(p, portal, f.log).catch((e: Error) => f.log(`! sandbox blocks: ${e.message}`))
  f.log(`\nWatching connectors/ and ${SANDBOX_DIR}/ — Ctrl+C stops the dev instance.`)

  let timer: NodeJS.Timeout | undefined
  let busy = false
  const changed = new Set<"connectors" | "blocks">()
  const flush = async () => {
    if (busy) return void (timer = setTimeout(flush, 300))
    busy = true
    const what = new Set(changed)
    changed.clear()
    try {
      if (what.has("connectors") && (await buildInto(p, DEV_EXT_OUT, f.log))) {
        compose(["restart", "dev"])
        await waitHealthy(portal.baseUrl, p.dir)
        await reportExtension(portal, p, bundleHash(path.join(p.dir, DEV_EXT_OUT)), f.log)
      }
      if (what.has("blocks")) await syncSandboxBlocks(p, portal, f.log)
    } catch (e) {
      f.log(`✗ ${(e as Error).message}`)
    } finally {
      busy = false
    }
  }
  const on = (kind: "connectors" | "blocks") => () => {
    changed.add(kind)
    clearTimeout(timer)
    timer = setTimeout(flush, 400)
  }
  const watchers = [
    watch(path.join(p.dir, "connectors"), { recursive: true }, on("connectors")),
    ...(existsSync(path.join(p.dir, SANDBOX_DIR)) ? [watch(path.join(p.dir, SANDBOX_DIR), { recursive: true }, on("blocks"))] : []),
  ]
  await new Promise<void>((resolve) => {
    process.once("SIGINT", () => {
      for (const w of watchers) w.close()
      f.log("\n→ stopping the dev instance")
      try {
        compose(["stop", "dev"])
      } finally {
        resolve()
      }
    })
  })
}

// ---- upgrade (a project's instance) ------------------------------------------------------------

/** The SDK an image provides (its org.bodash.sdk label), pulling it first when it is not on this machine. */
function imageSdk(image: string, log: (m: string) => void): string | undefined {
  const inspect = () => spawnSync("docker", ["image", "inspect", "-f", `{{ index .Config.Labels "${SDK_LABEL}" }}`, image], { encoding: "utf8" })
  let r = inspect()
  if (r.status !== 0) {
    log(`→ pulling ${image}`)
    const pull = spawnSync("docker", ["pull", image], { stdio: "inherit" })
    if (pull.status !== 0) throw new Error(`cannot pull ${image}`)
    r = inspect()
  }
  const v = r.stdout?.trim()
  return v && v !== "<no value>" ? v : undefined
}

/**
 * `bodash upgrade` in a project: the official image of the target version must load this project's
 * connectors (its SDK label) — checked before anything changes; then backup, switch, deploy.
 */
export async function upgradeProject(f: InstallFlags, p: Project) {
  requireInstance(p.dir)
  requireDocker()
  const envPath = path.join(p.dir, ".env")
  const before = readFileSync(envPath, "utf8")
  const env = parseEnv(before)
  const current = env.BODASH_VERSION ?? "latest"
  const target = f.to ?? imageTag(CLI_VERSION)
  const image = `ghcr.io/${env.BODASH_IMAGE_ORG?.trim() || DEFAULT_IMAGE_ORG}/bodash:${target}`
  const provided = imageSdk(image, f.log)
  const fits = sdkCompatible({ range: p.sdk, installed: installedSdk(p.dir), image: provided })
  if (fits !== true) {
    if (!f.force) throw new Error(`${image} cannot run this project: ${fits}.\nPass --force to upgrade anyway (the extension will be switched off until it fits).`)
    f.log(`! ${fits} — going on (--force)`)
  }
  f.log(`→ backing up before the upgrade (${current} → ${target})`)
  if (f.dryRun) {
    f.log(`(dry run) would back up, set BODASH_VERSION=${target}, restart and deploy`)
    return
  }
  const saved = backup({ ...f, dir: p.dir })
  writeFileSync(envPath, setEnvVar(before, "BODASH_VERSION", target), { mode: 0o600 })
  docker(p.dir, ["up", "-d"])
  await deploy({ ...f, dir: p.dir, skipTests: true })
  f.log(`✓ upgraded to ${target}. Newer SDK features: \`npm install @bodash-app/sdk@^${provided ?? SDK_VERSION}\`.
To go back: set BODASH_VERSION=${current} in .env and \`docker compose up -d\`; the data: \`bodash restore ${saved.sql}\`.`)
}
