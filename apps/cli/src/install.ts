import { spawn, spawnSync } from "node:child_process"
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import readline from "node:readline/promises"
import {
  customImageOrg,
  generateSecrets,
  imageTag,
  mcpAddCommand,
  parseEnv,
  publicUrl,
  renderCompose,
  renderEnv,
  setEnvVar,
  TELEMETRY_SUMMARY,
} from "./install-files"
import { CLI_VERSION } from "./version"

/**
 * `bodash init | upgrade | backup | restore`: install and look after an
 * instance that runs from the official image with docker compose. The CLI
 * never runs the Portal itself — the image is the one way to do that.
 */

export interface InstallFlags {
  dir?: string
  port?: string
  url?: string
  telemetry?: boolean
  noTelemetry?: boolean
  yes?: boolean
  dryRun?: boolean
  to?: string
  /** upgrade: go on although the image's SDK does not fit the project. */
  force?: boolean
  /** deploy: build an image (official + the bundle) with this tag instead of restarting the local instance. */
  image?: string
  skipTests?: boolean
  cwd: string
  log: (msg: string) => void
}

export const COMPOSE_FILE = "docker-compose.yml"

export function docker(dir: string, args: string[], opts: { capture?: boolean; stdinFd?: number; stdoutFd?: number; env?: Record<string, string> } = {}) {
  const r = spawnSync("docker", ["compose", ...args], {
    cwd: dir,
    encoding: "utf8",
    env: opts.env ? { ...process.env, ...opts.env } : process.env,
    stdio: [opts.stdinFd ?? "ignore", opts.stdoutFd ?? (opts.capture ? "pipe" : "inherit"), "inherit"],
  })
  if (r.error) throw new Error(`cannot run docker: ${r.error.message}`)
  if (r.status !== 0) throw new Error(`docker compose ${args.join(" ")} failed (exit ${r.status})`)
  return r.stdout ?? ""
}

export function requireDocker() {
  const r = spawnSync("docker", ["compose", "version"], { stdio: "ignore" })
  if (r.status !== 0) throw new Error("Docker with the compose plugin is required: https://docs.docker.com/get-docker/")
}

/** Asks on a terminal; without one (or with --yes) the default is the answer. */
export async function ask(f: InstallFlags, question: string, fallback: string): Promise<string> {
  if (f.yes || !process.stdin.isTTY) return fallback
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr })
  try {
    return (await rl.question(`${question} [${fallback}] `)).trim() || fallback
  } finally {
    rl.close()
  }
}

export async function waitHealthy(base: string, dir: string, timeoutMs = 180_000) {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    try {
      if ((await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(3000) })).ok) return
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 2000))
  }
  throw new Error(`BoDash did not become healthy at ${base} within ${timeoutMs / 1000}s. See: docker compose logs app (in ${dir})`)
}

/** Where an instance lives: --dir, else the current directory when it holds one, else ./bodash. */
export function instanceDir(f: InstallFlags): string {
  if (f.dir) return path.resolve(f.cwd, f.dir)
  const here = path.resolve(f.cwd)
  return existsSync(path.join(here, COMPOSE_FILE)) && existsSync(path.join(here, ".env")) ? here : path.resolve(here, "bodash")
}

export function requireInstance(dir: string) {
  if (!existsSync(path.join(dir, COMPOSE_FILE)) || !existsSync(path.join(dir, ".env")))
    throw new Error(`no BoDash instance in ${dir} (docker-compose.yml and .env). Create one with \`bodash init\`, or pass --dir.`)
}

export const portOf = (dir: string) => Number(readFileSync(path.join(dir, COMPOSE_FILE), "utf8").match(/127\.0\.0\.1:(\d+):3000/)?.[1] ?? 3000)

export function openBrowser(url: string) {
  if (!process.stdout.isTTY) return
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open"
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url]
  try {
    spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref()
  } catch {
    /* no browser: the URL is printed anyway */
  }
}

// ---- init ------------------------------------------------------------------------------

/** The anonymous ping: --telemetry / --no-telemetry, else asked (default no). */
export async function askTelemetry(f: InstallFlags): Promise<boolean> {
  if (f.telemetry) return true
  if (f.noTelemetry) return false
  f.log("\nAnonymous usage ping (once a day, off unless you agree). It contains:")
  for (const line of TELEMETRY_SUMMARY) f.log(`  - ${line}`)
  f.log("  You can change it later in .env (BODASH_TELEMETRY) and see the last payload in Setup.")
  return /^y(es)?$/i.test(await ask(f, "Send it?", "no"))
}

export async function init(f: InstallFlags) {
  const dir = path.resolve(f.cwd, f.dir ?? "bodash")
  if (existsSync(path.join(dir, ".env"))) throw new Error(`${dir} already holds an instance. Upgrade it with \`bodash upgrade --dir ${f.dir ?? "bodash"}\`.`)

  const port = Number(f.port ?? (await ask(f, "Port to publish on 127.0.0.1", "3000")))
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`invalid port: ${f.port}`)
  const url = (f.url ?? (await ask(f, "URL people will open BoDash on", publicUrl(port)))).replace(/\/$/, "")

  const telemetry = await askTelemetry(f)

  const secrets = generateSecrets()
  const version = imageTag(CLI_VERSION)
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, COMPOSE_FILE), renderCompose(port))
  writeFileSync(path.join(dir, ".env"), renderEnv({ url, version, telemetry }, secrets), { mode: 0o600 })
  chmodSync(path.join(dir, ".env"), 0o600)
  f.log(`\n✓ wrote ${path.join(dir, COMPOSE_FILE)} and .env (secrets generated, mode 600)`)

  if (f.dryRun) {
    f.log("(dry run: not starting anything)")
    return
  }
  requireDocker()
  f.log("→ starting BoDash (the first start pulls the images)…")
  docker(dir, ["up", "-d"])
  const local = `http://127.0.0.1:${port}`
  await waitHealthy(local, dir)

  // The first token: narrow scopes, for the MCP client on this machine.
  const out = docker(dir, ["exec", "-T", "app", "bodash", "token", "create", `${os.hostname()}-mcp`], { capture: true })
  const token = out.split("\n").map((l) => l.trim()).filter(Boolean).pop()!

  f.log(`
BoDash is running at ${url}
  Sign in with this admin password (shown once; it is also in ${path.join(dir, ".env")}):
    ${secrets.adminPassword}

Connect Claude Code (the token has narrow scopes; revoke it any time under Tokens):
  ${mcpAddCommand({ url: local, token, cliVersion: CLI_VERSION })}

Back up ${path.join(dir, ".env")} separately from the database (\`bodash backup\`):
the database dump cannot be read without its encryption key.`)
  openBrowser(url)
}

// ---- backup / restore --------------------------------------------------------------------

export function backup(f: InstallFlags): { sql: string; env: string } {
  const dir = instanceDir(f)
  requireInstance(dir)
  requireDocker()
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const folder = path.join(dir, "backups")
  mkdirSync(folder, { recursive: true })
  const sql = path.join(folder, `bodash-${stamp}.sql`)
  const env = path.join(folder, `bodash-${stamp}.env`)
  const fd = openSync(sql, "w", 0o600)
  try {
    docker(dir, ["exec", "-T", "db", "pg_dump", "-U", "bodash", "--clean", "--if-exists", "bodash"], { stdoutFd: fd })
  } finally {
    closeSync(fd)
  }
  copyFileSync(path.join(dir, ".env"), env)
  chmodSync(env, 0o600)
  f.log(`✓ ${sql}\n✓ ${env}`)
  f.log("Keep these two files in DIFFERENT places: the dump without the key is unreadable, the key together with the dump is everything an attacker needs.")
  return { sql, env }
}

export async function restore(f: InstallFlags, file: string | undefined) {
  if (!file) throw new Error("usage: bodash restore <backup.sql> [--dir D] --yes")
  const dir = instanceDir(f)
  requireInstance(dir)
  const sql = path.resolve(f.cwd, file)
  if (!existsSync(sql)) throw new Error(`no such file: ${sql}`)
  if (!f.yes) throw new Error(`This replaces the data of the instance in ${dir} with ${sql}. Run again with --yes. (The .env must be the one saved with that backup.)`)
  requireDocker()
  docker(dir, ["stop", "app"])
  const fd = openSync(sql, "r")
  try {
    docker(dir, ["exec", "-T", "db", "psql", "-U", "bodash", "-d", "bodash", "-v", "ON_ERROR_STOP=1", "-q"], { stdinFd: fd })
  } finally {
    closeSync(fd)
  }
  docker(dir, ["start", "app"])
  await waitHealthy(`http://127.0.0.1:${portOf(dir)}`, dir)
  f.log("✓ restored. If /api/health reports a key mismatch, put back the .env saved with this backup.")
}

// ---- upgrade -----------------------------------------------------------------------------

export async function upgrade(f: InstallFlags) {
  const dir = instanceDir(f)
  requireInstance(dir)
  const envPath = path.join(dir, ".env")
  const before = readFileSync(envPath, "utf8")
  const env = parseEnv(before)
  const current = env.BODASH_VERSION ?? "latest"
  // An image the user built (their own connectors): only they know its next tag, and it may exist only locally.
  const org = customImageOrg(env)
  if (org && !f.to)
    throw new Error(`this instance runs your own image (BODASH_IMAGE_ORG=${org}, tag ${current}); upgrading to the official image would drop what you built into it.
Build the new version first (docs/DEPLOY.md › Extensions): check out v${CLI_VERSION === "dev" ? "<version>" : CLI_VERSION} in your bodash checkout, run the checks, then
  docker build --build-arg BODASH_EXTENSIONS_DIR=extensions/<namespace> --build-arg BODASH_VERSION=<version> -t ghcr.io/${org}/bodash:<version>-<namespace> .
  bodash upgrade --to <version>-<namespace>
To go back to the official image instead, remove BODASH_IMAGE_ORG from ${envPath} and run \`bodash upgrade\`.`)
  requireDocker()
  const target = f.to ?? imageTag(CLI_VERSION)
  if (target === "latest" && CLI_VERSION === "dev" && !f.to) f.log("(running from a checkout: following the `latest` tag; pass --to <version> to pin)")
  f.log(`→ backing up before the upgrade (${current} → ${target})`)
  const saved = f.dryRun ? undefined : backup(f)
  if (f.dryRun) {
    f.log(`(dry run) would set BODASH_VERSION=${target}${org ? ` (your image, ghcr.io/${org}/bodash)` : ""}, pull and restart`)
    return
  }
  writeFileSync(envPath, setEnvVar(before, "BODASH_VERSION", target), { mode: 0o600 })
  // Your own image may exist only on this machine (built here, never pushed): pulling it would fail.
  docker(dir, org ? ["pull", "--ignore-pull-failures"] : ["pull"])
  docker(dir, ["up", "-d"])
  await waitHealthy(`http://127.0.0.1:${portOf(dir)}`, dir)
  f.log(`✓ upgraded to ${target}.
To go back: set BODASH_VERSION=${current} in .env and \`docker compose up -d\`. Migrations only add, so the older image still reads the data;
for a full rollback of the data, \`bodash restore ${saved?.sql}\` (with the .env saved next to it).`)
}
