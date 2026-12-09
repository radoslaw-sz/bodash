import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, watch, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { createPortalClient, PortalError, SDK_VERSION, type ExtensionReport } from "@bodash/core"
import { savedProjectDir, withLogin } from "./config-files"
import { readConfig, writeConfig } from "./config"
import { claudeConfigFile, claudeConfigLabel, DEFAULT_IMAGE_ORG, shadowingEntries, defaultLocation, mcpEntryFits, generateSecrets, imageTag, mcpAddCommand, newFollowUps, parseEnv, publicUrl, renderEnv, setEnvVar } from "./install-files"
import {
  ask,
  askTelemetry,
  backup,
  confirm,
  COMPOSE_FILE,
  docker,
  loginUrl,
  openBrowser,
  pickPort,
  portOf,
  requireDocker,
  requireInstance,
  restore,
  waitHealthy,
  type InstallFlags,
} from "./install"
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
  PROJECT_MANIFEST,
  randomNamespace,
  type Project,
  type SandboxBlockSource,
} from "./project-files"
import { runScan } from "./scan"
import { CLI_VERSION } from "./version"

/**
 * A BoDash project (docs/DEPLOY.md): the folder that runs the user's BoDash from the official image and holds
 * their own connectors and sandbox blocks. `new` makes one and starts it; `open`, `upgrade`, `backup`,
 * `restore` look after its instance; `dev` runs a second instance that reloads the connectors as they change;
 * `deploy` builds the bundle the instance loads at start-up and restarts it; `blocks pull` saves the
 * instance's sandbox blocks into git.
 */

type Portal = ReturnType<typeof createPortalClient>

/**
 * The project a command works on: --dir, else the current directory when it is one, else the one this
 * computer's default login was made by (`new` saves it) — said first, so a command run from another
 * repository never touches an instance silently.
 */
export function requireProject(f: InstallFlags): Project {
  if (f.dir) {
    const dir = path.resolve(f.cwd, f.dir)
    const p = readProject(dir)
    if (!p) throw new Error(`${dir} is not a BoDash project (no ${PROJECT_MANIFEST}).`)
    return p
  }
  const here = readProject(path.resolve(f.cwd))
  if (here) return here
  const saved = savedProjectDir(readConfig())
  const p = saved && existsSync(path.join(saved, PROJECT_MANIFEST)) ? readProject(saved) : undefined
  if (!p) throw new Error(`${path.resolve(f.cwd)} is not a BoDash project (no ${PROJECT_MANIFEST}). Make one with \`npx @bodash-app/cli new\`, or pass --dir.`)
  f.log(`project: ${p.dir}`)
  return p
}

const envOf = (dir: string) => (existsSync(path.join(dir, ".env")) ? parseEnv(readFileSync(path.join(dir, ".env"), "utf8")) : {})

/** The instance of this project, as the CLI on this machine reaches it (loopback + the token in .env). */
function instancePortal(p: Project): Portal {
  const token = process.env.BODASH_TOKEN ?? envOf(p.dir).BODASH_TOKEN
  return createPortalClient(`http://127.0.0.1:${portOf(p.dir)}`, { token })
}

/**
 * `bodash mcp` started in a project: BODASH_URL / BODASH_TOKEN come from the project's .env, unless the
 * environment sets them; BODASH_PROJECT_DIR is the project.
 */
export function projectMcpEnv(cwd: string): void {
  const p = readProject(cwd)
  if (!p || !existsSync(path.join(cwd, COMPOSE_FILE))) return
  const env = envOf(cwd)
  // An empty variable is not set: the plugin passes \`\${BODASH_URL:-}\`.
  if (!process.env.BODASH_URL?.trim()) process.env.BODASH_URL = `http://127.0.0.1:${portOf(cwd)}`
  if (env.BODASH_TOKEN && !process.env.BODASH_TOKEN?.trim()) process.env.BODASH_TOKEN = env.BODASH_TOKEN
  if (!process.env.BODASH_PROJECT_DIR?.trim()) process.env.BODASH_PROJECT_DIR = cwd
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

/** The project's dependencies, installed when they are missing (a fresh clone). */
function ensureInstalled(p: Project, log: (m: string) => void) {
  if (existsSync(path.join(p.dir, "node_modules", "@bodash-app", "sdk", "package.json"))) return
  const pm = packageManager(p.dir)
  log(`→ installing the project's dependencies (${pm} install)`)
  run(pm, pm === "npm" ? ["install", "--no-audit", "--no-fund"] : ["install"], p.dir, `${pm} install`)
}

// ---- building: the project's own SDK ------------------------------------------------------------

interface SdkBuild {
  buildExtension(projectDir: string, outDir?: string): Promise<{ connectors: string[]; bytes: number; manifest: { builtWith: string }; warnings?: string[] }>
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
    // An older SDK has no warnings; recordings that look like real emails or tokens are committed with the project.
    for (const w of r.warnings ?? []) log(`! ${w}`)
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

/** The git work tree `dir` is in (its top level), if any. */
function gitTopLevel(dir: string): string | undefined {
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: dir, encoding: "utf8", timeout: 15_000 })
  return r.status === 0 && r.stdout.trim() ? path.resolve(r.stdout.trim()) : undefined
}

const has = (cmd: string, args: string[]) => {
  const r = spawnSync(cmd, args, { stdio: "ignore", timeout: 15_000 })
  return !r.error && r.status === 0
}

const homeProject = () => path.join(os.homedir(), "bodash")
const tilde = (p: string) => (p.startsWith(os.homedir() + path.sep) ? `~${p.slice(os.homedir().length)}` : p)

/** --dir, else this directory or ~/bodash: asked on a terminal, the default as `defaultLocation` says. */
async function chooseDir(f: InstallFlags, cwd: string, repo: string | undefined): Promise<string> {
  if (f.dir) return path.resolve(cwd, f.dir)
  const empty = readdirSync(cwd).length === 0
  const def = defaultLocation({ empty, repo })
  const home = homeProject()
  if (cwd === home) return home
  if (def.why) f.log(`(${def.why}: the default is ${tilde(home)})`)
  const answer = await ask(f, `Create the BoDash project in:\n  [1] this directory (${tilde(cwd)})\n  [2] ${tilde(home)}\nChoose`, def.where === "here" ? "1" : "2")
  if (answer.trim() === "1") {
    if (repo) f.log(`! ${cwd} is inside the git repository ${repo}: the project's files (and .env, which .gitignore keeps out) go into it.`)
    return cwd
  }
  if (answer.trim() !== "2") throw new Error(`answer 1 or 2 (got "${answer.trim()}")`)
  return home
}

/** --namespace / the argument, else asked on a terminal with a random default; checked either way. */
async function chooseNamespace(f: InstallFlags, given: string | undefined): Promise<string> {
  if (given) return checkNamespace(given)
  const fallback = randomNamespace()
  for (let tries = 0; ; tries++) {
    const ns = (await ask(f, `Namespace for your own connectors (in their ids, e.g. ${fallback}.jira; hard to change later)`, fallback)).trim()
    try {
      return checkNamespace(ns)
    } catch (e) {
      if (tries >= 2 || !process.stdin.isTTY || f.yes) throw e
      f.log(`  ${(e as Error).message}`)
    }
  }
}

/** Files of the skeleton that would overwrite something already in `dir`. */
const clashes = (dir: string, files: string[]) => files.filter((file) => existsSync(path.join(dir, file)))

/**
 * `bodash new`: a BoDash project and its instance, started — the one way to run BoDash. Then this computer
 * is signed in (the login keeps the project's dir), the browser opens signed in, and, asked first, Claude Code
 * gets the MCP server (every repository) and the repository `new` was run in is scanned.
 */
export async function newProject(f: InstallFlags, namespaceArg: string | undefined) {
  const cwd = path.resolve(f.cwd)
  const legacy = path.join(os.homedir(), ".bodash")
  if (existsSync(path.join(legacy, COMPOSE_FILE)) && !existsSync(path.join(legacy, PROJECT_MANIFEST)))
    f.log(`! ${legacy} holds an instance made by \`bodash init\`, which is no longer supported (the new project is a separate instance). Remove it when you no longer need it: cd ${legacy} && docker compose down -v`)

  // Before anything is written: a half-made project would refuse the next attempt.
  if (!f.dryRun) requireDocker()
  const repo = gitTopLevel(cwd)
  const dir = await chooseDir(f, cwd, repo)
  if (existsSync(path.join(dir, PROJECT_MANIFEST)) || existsSync(path.join(dir, ".env"))) throw new Error(`${dir} already holds a BoDash project or instance.`)
  const namespace = await chooseNamespace(f, namespaceArg ?? f.namespace)

  // Never the port of `bodash dev`, which this project starts next to it.
  const port = await pickPort(f, [DEFAULT_DEV_PORT])
  const url = (f.url ?? publicUrl(port)).replace(/\/$/, "")
  const telemetry = await askTelemetry(f)

  const skeleton = projectSkeleton(namespace, { sdkVersion: SDK_VERSION, cliVersion: CLI_VERSION, port })
  if (existsSync(dir)) {
    const taken = clashes(dir, Object.keys(skeleton))
    if (taken.length) throw new Error(`${dir} already has ${taken.join(", ")}: pick an empty directory (or --dir).`)
  }
  mkdirSync(dir, { recursive: true })
  for (const [file, text] of Object.entries(skeleton)) writeFileSync(path.join(dir, file), text)
  // Created here (not by Docker, which would make them root's): the bundle the instance mounts, the dev instance's.
  for (const d of ["connectors", SANDBOX_DIR, EXT_OUT, DEV_EXT_OUT, DEV_DATA]) mkdirSync(path.join(dir, d), { recursive: true })
  for (const d of ["connectors", SANDBOX_DIR]) writeFileSync(path.join(dir, d, ".gitkeep"), "")
  const secrets = generateSecrets()
  const envPath = path.join(dir, ".env")
  writeFileSync(envPath, renderEnv({ url, version: imageTag(CLI_VERSION), telemetry, namespace }, secrets), { mode: 0o600 })
  chmodSync(envPath, 0o600)
  f.log(`✓ BoDash project in ${dir} (namespace "${namespace}": your connectors will be ${namespace}.<name>)`)
  // Its own repository, unless it sits inside one already.
  if (!gitTopLevel(dir) && spawnSync("git", ["init", "-q"], { cwd: dir }).status === 0) f.log("✓ git init")

  if (f.dryRun) {
    f.log("(dry run: not installing or starting anything)")
    return
  }
  f.log("→ installing @bodash-app/sdk…")
  run("npm", ["install", "--no-audit", "--no-fund"], dir, "npm install")
  f.log("→ starting BoDash (the first start pulls the images)…")
  docker(dir, ["up", "-d"])
  const local = `http://127.0.0.1:${port}`
  await waitHealthy(local, dir)
  const out = docker(dir, ["exec", "-T", "app", "bodash", "token", "create", `${os.hostname()}-${namespace}`], { capture: true })
  const token = out.split("\n").map((l) => l.trim()).filter(Boolean).pop()!
  writeFileSync(envPath, setEnvVar(readFileSync(envPath, "utf8"), "BODASH_TOKEN", token), { mode: 0o600 })
  // This computer's CLI is signed in (as `bodash login` would), with the project's dir: `bodash mcp` and the
  // project commands find it from any repository.
  const config = writeConfig(withLogin(readConfig(f.log), local, token, { makeDefault: true, dir }))

  const link = await loginUrl(url, secrets.authSecret)
  f.log(`
BoDash is running at ${url}
  Opening a sign-in link (valid 10 minutes, once; \`npx @bodash-app/cli open\` makes a new one, from anywhere):
    ${link}
  Admin password, for later (also in ${envPath}):
    ${secrets.adminPassword}
  This computer's API token: ${config} (readable by you only; revoke it any time under API tokens).

Back up ${envPath} separately from the database (\`npx @bodash-app/cli backup\`): the dump cannot be read without its key.
`)
  openBrowser(link)
  await followUps(f, dir, local, token, repo && repo !== dir ? repo : undefined)
  f.log(`
Your own connectors, in ${dir}:
  BoDash offers \`/mcp__bodash__build-connector ${namespace}.<name>\` for each one a scan proposes
  npx bodash deploy    tests, bundle, restart this instance — no image to build
  npx bodash dev       optional: a scratch instance on http://127.0.0.1:${DEFAULT_DEV_PORT} (own empty data) that reloads them as you edit`)
}

/**
 * After `new`: connect Claude Code (user scope, no secret: `bodash mcp` reads the saved login) and scan the
 * repository `new` was run in, so the browser that just opened shows it live. Asked first on a terminal.
 */
async function followUps(f: InstallFlags, dir: string, local: string, token: string, repo: string | undefined) {
  const hasClaude = has("claude", ["--version"])
  const pkg = CLI_VERSION === "dev" ? "@bodash-app/cli" : `@bodash-app/cli@${CLI_VERSION}`
  const current = hasClaude ? spawnSync("claude", ["mcp", "get", "bodash"], { encoding: "utf8", timeout: 30_000 }) : undefined
  const fits = current?.status === 0 ? mcpEntryFits(current.stdout, { url: local, pkg }) : null
  const plan = newFollowUps({
    interactive: !!process.stdin.isTTY,
    yes: !!f.yes,
    noMcp: !!f.noMcp,
    noScan: !!f.noScan,
    hasClaude,
    mcpExists: fits === true,
    mcpStale: fits === false,
    repo,
  })
  const command = mcpAddCommand({ url: local, cliVersion: CLI_VERSION })
  const where = claudeConfigLabel()
  const add = () => {
    const ok = has("claude", ["mcp", "add", "-s", "user", "bodash", "-e", `BODASH_URL=${local}`, "--", "npx", "-y", pkg, "mcp"])
    f.log(ok ? `✓ Claude Code connected (user scope: every repository; in ${where})` : `! could not register the MCP server; run it yourself:\n  ${command}`)
    if (ok) f.log(`  Another Claude Code configuration (CLAUDE_CONFIG_DIR)? Run there too: CLAUDE_CONFIG_DIR=<dir> ${command}`)
  }

  if (plan.mcp === "exists") f.log(`✓ Claude Code already has this BoDash (in ${where})`)
  else if (plan.mcp === "replace" || (plan.mcp === "ask-replace" && (await confirm(f, `Claude Code (${where}) has a server named "bodash" for another BoDash or CLI version. Replace it with this one?`)))) {
    has("claude", ["mcp", "remove", "-s", "user", "bodash"])
    add()
  } else if (plan.mcp === "ask-replace") f.log(`Left the existing "bodash" server as it is. To point it here:\n  claude mcp remove -s user bodash && ${command}`)
  else if (plan.mcp === "print") f.log(`Connect Claude Code, for every repository:\n  ${command}`)
  else if (plan.mcp === "add" || (await confirm(f, "Connect Claude Code to this BoDash, in every repository?"))) add()
  else f.log(`Later, to connect Claude Code:\n  ${command}`)
  if (hasClaude && !f.noMcp) await removeShadowing(f, local, pkg)

  const later = `In each repository you want on the dashboard, ask Claude Code: “Scan this repo for BoDash”.`
  if (plan.scan === "skip") return f.log(`\n${later}`)
  if (plan.scan === "ask" && !(await confirm(f, `Scan ${repo} now? Claude Code reads it (read-only) and BoDash shows the progress; a few minutes.`))) return f.log(`\n${later}`)
  const portal = createPortalClient(local, { token })
  try {
    await runScan({ dir: repo!, portal, token, claudeBin: "claude", progress: true, log: f.log })
  } catch (e) {
    f.log(`! the scan did not finish: ${(e as Error).message}\n  Try again with \`npx @bodash-app/cli scan ${repo}\`, or ask Claude Code “Scan this repo for BoDash”.`)
  }
  f.log(`\n${later}`)
}

/**
 * Local-scope `bodash` servers left in other repositories (an older install, a token pasted into the entry) win
 * over the user-scope one there: listed, and removed after a yes (`claude mcp remove -s local` in each).
 */
async function removeShadowing(f: InstallFlags, local: string, pkg: string) {
  const file = claudeConfigFile()
  let config: unknown
  try {
    config = JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return
  }
  const found = shadowingEntries(config, { url: local, pkg })
  if (!found.length) return
  f.log(`\nOlder "bodash" servers in ${file} win over this one in their repositories:`)
  for (const e of found) f.log(`  ${e.dir}: ${e.why}`)
  const cmd = (dir: string) => `cd ${JSON.stringify(dir)} && claude mcp remove -s local bodash`
  if (!(f.yes || (process.stdin.isTTY && (await confirm(f, "Remove them, so those repositories use this BoDash?"))))) {
    f.log(`Left as they are. To remove them later:\n${found.map((e) => `  ${cmd(e.dir)}`).join("\n")}`)
    return
  }
  for (const e of found) {
    const ok = existsSync(e.dir) && spawnSync("claude", ["mcp", "remove", "-s", "local", "bodash"], { cwd: e.dir, stdio: "ignore", timeout: 30_000 }).status === 0
    f.log(ok ? `  ✓ removed in ${e.dir}` : `  ! could not remove it in ${e.dir}; run: ${cmd(e.dir)}`)
  }
}

// ---- open / backup / restore -------------------------------------------------------------------

/** `bodash open`: a fresh sign-in link to the project's instance (the one `new` opened lasts 10 minutes). */
export async function open(f: InstallFlags) {
  const p = requireProject(f)
  requireInstance(p.dir)
  const env = envOf(p.dir)
  const url = env.BODASH_URL || publicUrl(portOf(p.dir))
  if (!env.BODASH_AUTH_SECRET) {
    f.log(url)
    openBrowser(url)
    return
  }
  const link = await loginUrl(url, env.BODASH_AUTH_SECRET)
  f.log(`Sign-in link (valid 10 minutes, once):\n  ${link}`)
  openBrowser(link)
}

export const backupProject = (f: InstallFlags) => void backup(f, requireProject(f).dir)
export const restoreProject = (f: InstallFlags, file: string | undefined) => restore(f, requireProject(f).dir, file)

// ---- deploy ---------------------------------------------------------------------------------

export async function deploy(f: InstallFlags) {
  const p = requireProject(f)
  ensureInstalled(p, f.log)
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
  ensureInstalled(p, f.log)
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
  f.log(`→ starting a scratch instance on ${portal.baseUrl} (no sign-in, loopback only; its own empty data in ${DEV_DATA}/)`)
  f.log(`  Your BoDash, with your repositories, stays on http://127.0.0.1:${portOf(p.dir)}: \`npx bodash deploy\` puts the connectors there.`)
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
  const saved = backup(f, p.dir)
  writeFileSync(envPath, setEnvVar(before, "BODASH_VERSION", target), { mode: 0o600 })
  docker(p.dir, ["up", "-d"])
  await deploy({ ...f, dir: p.dir, skipTests: true })
  f.log(`✓ upgraded to ${target}. Newer SDK features: \`npm install @bodash-app/sdk@^${provided ?? SDK_VERSION}\`.
To go back: set BODASH_VERSION=${current} in .env and \`docker compose up -d\`; the data: \`bodash restore ${saved.sql}\`.`)
}
