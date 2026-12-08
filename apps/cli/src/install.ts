import { spawn, spawnSync } from "node:child_process"
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import readline from "node:readline/promises"
import { parseEnv, TELEMETRY_SUMMARY, telemetryChoice } from "./install-files"

/**
 * The pieces every project command uses to run and look after its instance (the official image with docker
 * compose; the CLI never runs the Portal itself): docker, questions, ports, the sign-in link, backup / restore.
 * The commands are in project.ts.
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
  /** new: the namespace of the project's connectors. */
  namespace?: string
  /** new: do not register the MCP server in Claude Code / do not scan the repository. */
  noMcp?: boolean
  noScan?: boolean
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
  const info = spawnSync("docker", ["info"], { stdio: "ignore", timeout: 30_000 })
  if (info.status !== 0) throw new Error("Docker is installed but not running: start it (Docker Desktop, or the docker service) and run this again.")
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
    // A ref'd timer, not AbortSignal.timeout (unref'd): while the container starts, Docker's port proxy can
    // accept a connection that never answers, and with only unref'd handles left Node exits mid-await, code 0.
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), 3000)
    try {
      if ((await fetch(`${base}/api/health`, { signal: abort.signal })).ok) return
    } catch {
      /* not up yet */
    } finally {
      clearTimeout(timer)
    }
    await new Promise((r) => setTimeout(r, 2000))
  }
  throw new Error(`BoDash did not become healthy at ${base} within ${timeoutMs / 1000}s. See: docker compose logs app (in ${dir})`)
}

export function requireInstance(dir: string) {
  if (!existsSync(path.join(dir, COMPOSE_FILE)) || !existsSync(path.join(dir, ".env")))
    throw new Error(`no BoDash instance in ${dir} (docker-compose.yml and .env): a project made with \`bodash new\` has both.`)
}

/** A yes/no question; on a terminal the default is the one given, without one (or with --yes) it is yes. */
export async function confirm(f: InstallFlags, question: string, fallback: "yes" | "no" = "yes"): Promise<boolean> {
  const hint = fallback === "yes" ? "Y/n" : "y/N"
  const a = await ask(f, question, hint)
  if (a === hint) return f.yes || !process.stdin.isTTY ? true : fallback === "yes"
  return /^y(es)?$/i.test(a)
}

/** The first port from `start` nobody listens on at 127.0.0.1 (a published Docker port counts), skipping `skip`. */
export async function freePort(start = 3000, skip: number[] = []): Promise<number> {
  const free = (port: number) =>
    new Promise<boolean>((resolve) => {
      const srv = net.createServer()
      srv.once("error", () => resolve(false))
      srv.listen(port, "127.0.0.1", () => srv.close(() => resolve(true)))
    })
  for (let p = start; p < start + 50; p++) if (!skip.includes(p) && (await free(p))) return p
  throw new Error(`no free port between ${start} and ${start + 49}; pass --port`)
}

/** --port, else the first free one from 3000 (said when it is not 3000). */
export async function pickPort(f: InstallFlags, skip: number[] = []): Promise<number> {
  if (f.port) {
    const port = Number(f.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`invalid port: ${f.port}`)
    return port
  }
  const port = await freePort(3000, skip)
  if (port !== 3000) f.log(`port 3000 is taken: using ${port} (--port to pick another)`)
  return port
}

/**
 * A one-time sign-in link (10 minutes) for the instance's admin, signed with its BODASH_AUTH_SECRET: `init`,
 * `new` and `open` open it, so nobody copies the admin password into the browser.
 */
export async function loginUrl(url: string, authSecret: string): Promise<string> {
  const { signLoginTicket } = await import("@bodash/core/server")
  return `${url.replace(/\/$/, "")}/login?ticket=${signLoginTicket(authSecret)}`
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

// ---- telemetry ---------------------------------------------------------------------------

/** The anonymous ping: --telemetry / --no-telemetry / DO_NOT_TRACK, else asked on a terminal (default yes), else off. */
export async function askTelemetry(f: InstallFlags): Promise<boolean> {
  const choice = telemetryChoice({ telemetry: f.telemetry, noTelemetry: f.noTelemetry, doNotTrack: process.env.DO_NOT_TRACK, interactive: !!process.stdin.isTTY, yes: f.yes })
  if (choice !== "ask") return choice
  f.log("\nAnonymous usage ping, once a day (on by default; answer no to turn it off). It contains:")
  for (const line of TELEMETRY_SUMMARY) f.log(`  - ${line}`)
  f.log("  You can change it later in .env (BODASH_TELEMETRY) and see the last payload in Setup.")
  return !/^n(o)?$/i.test((await ask(f, "Send it?", "yes")).trim())
}

// ---- backup / restore --------------------------------------------------------------------

export function backup(f: InstallFlags, dir: string): { sql: string; env: string } {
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

export async function restore(f: InstallFlags, dir: string, file: string | undefined) {
  if (!file) throw new Error("usage: bodash restore <backup.sql> [--dir D] [--yes]")
  requireInstance(dir)
  const sql = path.resolve(f.cwd, file)
  if (!existsSync(sql)) throw new Error(`no such file: ${sql}`)
  const what = `This replaces the data of the instance in ${dir} with ${sql} (the .env must be the one saved with that backup).`
  if (!f.yes) {
    if (!process.stdin.isTTY) throw new Error(`${what} Run again with --yes.`)
    if (!(await confirm(f, `${what} Go on?`, "no"))) throw new Error("not restored")
  }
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
