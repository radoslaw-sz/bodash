/**
 * bodash CLI.
 *
 *   bodash init             install an instance here: docker-compose.yml + .env with generated secrets, start it, create a token, print the MCP command
 *   bodash new <namespace>  a BoDash project: your own repository with your connectors and sandbox blocks, and the instance that runs them
 *   bodash dev | deploy     (in a project) a second instance that reloads your connectors | bundle them and restart the instance
 *   bodash blocks pull      (in a project) save the instance's sandbox blocks into sandbox-blocks/
 *   bodash upgrade          back up, then move the instance to this CLI's version (or --to); in a project, checks the image runs its connectors
 *   bodash backup | restore <file>   pg_dump + the .env, kept in separate files
 *   bodash mcp              the MCP server for Claude Code (stdio); BODASH_URL, BODASH_TOKEN
 *   bodash scan [dir]       headless discovery: Portal prompt + JSON schema → `claude -p` → POST /api/scan
 *   bodash prompt <name>    print a rendered Portal prompt (for agents without MCP, or to paste)
 *   bodash discovery        print the merged discovery (connected / available / proposed)
 *   bodash store import     copy the local data (.bodash) into the Postgres store (BODASH_DATABASE_URL)
 *   bodash migrate          apply database migrations (also done at start-up)
 *   bodash token create|list|revoke   API tokens (run where BODASH_DATABASE_URL is set, e.g. in the container)
 *   bodash secrets rotate   re-encrypt stored credentials with the current BODASH_ENCRYPTION_KEY
 *
 * The CLI contains no AI logic: the prompt and schema come from the Portal,
 * the model runs inside Claude Code.
 */
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { backup, init, instanceDir, restore, upgrade, type InstallFlags } from "./install"
import { blocksPull, deploy, dev, newProject, projectMcpEnv, upgradeProject } from "./project"
import { readProject } from "./project-files"
import { CLI_VERSION } from "./version"
import { createPortalClient, PortalError, type Discovery, type SubmitScanResponse } from "@bodash/core"

const USAGE = `Usage:
  bodash init [--dir D] [--port N] [--url URL] [--telemetry | --no-telemetry] [--yes] [--dry-run]
  bodash new <namespace> [--dir D] [--port N] [--url URL] [--telemetry | --no-telemetry] [--yes] [--dry-run]
  bodash dev [--dir D] [--port N]                   (in a project)
  bodash deploy [--dir D] [--skip-tests] [--image TAG]   (in a project)
  bodash blocks pull [--dir D]                      (in a project)
  bodash upgrade [--dir D] [--to VERSION] [--force] [--dry-run]
  bodash backup [--dir D]
  bodash restore <backup.sql> [--dir D] --yes
  bodash mcp
  bodash scan [dir] [--portal URL] [--dry-run] [--no-progress] [--model M] [--claude-bin PATH]
  bodash prompt <name> [--arg key=value ...] [--portal URL]
  bodash discovery [--portal URL]
  bodash store import [--from DIR] [--force]
  bodash migrate
  bodash token create <name> [--scopes read,views:write,data:read,scan:write] | list | revoke <id>
  bodash secrets rotate

Env: BODASH_URL (default http://localhost:3000), BODASH_TOKEN (API token), BODASH_DATABASE_URL (store import, migrate, token, secrets)`

/** Read-only toolset for the headless scan agent. */
const SCAN_ALLOWED_TOOLS = [
  "Read",
  "Glob",
  "Grep",
  "Bash(git remote:*)",
  "Bash(git log:*)",
  "Bash(git branch:*)",
  "Bash(git symbolic-ref:*)",
  "Bash(git rev-parse:*)",
  "Bash(git ls-files:*)",
  "Bash(git status:*)",
  "Bash(git config --get:*)",
  "Bash(ls:*)",
]
const SCAN_DISALLOWED_TOOLS = ["Edit", "Write", "NotebookEdit", "WebFetch", "WebSearch"]

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    portal: { type: "string" },
    "dry-run": { type: "boolean", default: false },
    "no-progress": { type: "boolean", default: false },
    model: { type: "string" },
    "claude-bin": { type: "string", default: "claude" },
    arg: { type: "string", multiple: true, default: [] },
    from: { type: "string" },
    force: { type: "boolean", default: false },
    scopes: { type: "string" },
    dir: { type: "string" },
    port: { type: "string" },
    url: { type: "string" },
    to: { type: "string" },
    image: { type: "string" },
    "skip-tests": { type: "boolean", default: false },
    telemetry: { type: "boolean", default: false },
    "no-telemetry": { type: "boolean", default: false },
    yes: { type: "boolean", short: "y", default: false },
    help: { type: "boolean", short: "h", default: false },
    version: { type: "boolean", short: "v", default: false },
  },
})

const portal = createPortalClient(values.portal ?? process.env.BODASH_URL, { token: process.env.BODASH_TOKEN })
const log = (msg: string) => process.stderr.write(msg + "\n")
/** pnpm runs root scripts from the workspace root; INIT_CWD is where the user typed the command. */
const userCwd = process.env.INIT_CWD ?? process.cwd()

const PROGRESS_TOOL = "mcp__bodash__report_scan_progress"

/**
 * MCP config exposing the bodash server to the headless agent so it can
 * report live progress. From a checkout it runs the TypeScript
 * source; the published CLI runs itself with `mcp`.
 */
function progressMcpConfig(): string | undefined {
  // The published CLI carries the MCP server: run this very file with `mcp`.
  if (CLI_VERSION !== "dev") {
    const env = { BODASH_URL: portal.baseUrl, ...(process.env.BODASH_TOKEN && { BODASH_TOKEN: process.env.BODASH_TOKEN }) }
    return JSON.stringify({ mcpServers: { bodash: { command: process.execPath, args: [fileURLToPath(import.meta.url), "mcp"], env } } })
  }
  const root = fileURLToPath(new URL("../../../", import.meta.url))
  const tsx = path.join(root, "apps/mcp/node_modules/tsx/dist/cli.mjs")
  const src = path.join(root, "apps/mcp/src/index.ts")
  const args = existsSync(tsx) && existsSync(src) ? [tsx, src] : undefined
  if (!args) return undefined
  return JSON.stringify({ mcpServers: { bodash: { command: process.execPath, args, env: { BODASH_URL: portal.baseUrl, ...(process.env.BODASH_TOKEN && { BODASH_TOKEN: process.env.BODASH_TOKEN }) } } } })
}

function runClaude(bin: string, args: string[], stdin: string, cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, stdio: ["pipe", "pipe", "inherit"] })
    let out = ""
    child.stdout.on("data", (d: Buffer) => (out += d.toString()))
    child.on("error", (err) => reject(new Error(`cannot start "${bin}": ${err.message}. Is Claude Code installed? (--claude-bin)`)))
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`claude exited with code ${code}\n${out.slice(0, 2000)}`))))
    child.stdin.end(stdin)
  })
}

/**
 * The scan agent reports live progress through an MCP tool. If that server did not connect (or the model skipped
 * the calls) the run still succeeds, silently, and the dashboard shows only the result. Say so.
 */
async function warnWithoutProgress(repoId: string | undefined, since: number) {
  const res = await portal.get("/api/scan/progress").catch(() => undefined)
  const list = res?.ok ? (res.body as { progress?: { repoId: string; events: { at: string }[] }[] }).progress : undefined
  if (!list) return // cannot tell
  const seen = list.find((p) => p.repoId === repoId)?.events.filter((e) => Date.parse(e.at) >= since).length ?? 0
  if (!seen) log("  ! no live progress reached BoDash: the agent's progress tool was unavailable (MCP server not connected?) or not called. The result is unaffected.")
}

async function scan() {
  const dir = path.resolve(userCwd, positionals[1] ?? ".")
  if (!existsSync(dir)) throw new Error(`directory not found: ${dir}`)

  log(`→ fetching scan prompt and schema from ${portal.baseUrl}`)
  const [prompt, schemaRes] = await Promise.all([portal.prompt("scan-repo", { output: "stdout" }), portal.get("/api/schemas/scan-result")])
  if (!schemaRes.ok) throw new PortalError("cannot fetch ScanResult schema", schemaRes.status, schemaRes.body)
  // claude's validator does not ship the draft 2020-12 meta-schema; the schema itself is plain enough without it.
  const { $schema: _meta, ...schema } = schemaRes.body as Record<string, unknown>

  const mcpConfig = values["no-progress"] || values["dry-run"] ? undefined : progressMcpConfig()
  const args = [
    "-p",
    "--output-format", "json",
    "--json-schema", JSON.stringify(schema),
    "--allowedTools", [...SCAN_ALLOWED_TOOLS, ...(mcpConfig ? [PROGRESS_TOOL] : [])].join(" "),
    ...(mcpConfig ? ["--mcp-config", mcpConfig] : []),
    "--disallowedTools", SCAN_DISALLOWED_TOOLS.join(" "),
    "--permission-mode", "dontAsk",
    "--strict-mcp-config",
    ...(values.model ? ["--model", values.model] : []),
  ]
  log(`→ scanning ${dir} with ${values["claude-bin"]} -p (read-only tools) — this can take a few minutes`)
  if (mcpConfig) log(`  live progress: ${portal.baseUrl}/repositories/add`)
  const startedAt = Date.now()
  const raw = await runClaude(values["claude-bin"]!, args, prompt, dir)

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown }
  try {
    envelope = JSON.parse(raw)
  } catch {
    throw new Error(`unexpected output from claude (not JSON):\n${raw.slice(0, 2000)}`)
  }
  if (envelope.is_error || !envelope.structured_output) throw new Error(`claude did not return a structured result:\n${envelope.result ?? raw.slice(0, 2000)}`)
  const result = envelope.structured_output
  if (mcpConfig) await warnWithoutProgress((result as { repo?: { id?: string } }).repo?.id, startedAt)
  if (values["dry-run"]) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n")
    return
  }

  const res = await portal.post<SubmitScanResponse>("/api/scan", result)
  const body = res.body
  if (!body.ok) {
    log("✗ BoDash rejected the scan:")
    for (const e of body.errors) log(`  - ${e}`)
    process.stdout.write(JSON.stringify(result, null, 2) + "\n")
    process.exitCode = 2
    return
  }
  const s = body.summary
  log(`✓ ${s.repo} submitted`)
  if (s.connected.length) log(`  connected: ${s.connected.join(", ")}`)
  if (s.available.length) log(`  available (enter credentials): ${s.available.join(", ")}`)
  if (s.proposed.length) log(`  proposed new connectors: ${s.proposed.join(", ")}`)
  if (s.unsupported.length) log(`  detected, no connector: ${s.unsupported.join(", ")}`)
  for (const w of body.warnings) log(`  ! ${w}`)
  log(`  → ${body.onboardingUrl}`)
}

async function prompt() {
  const name = positionals[1]
  if (!name) throw new Error("missing prompt name")
  const args = Object.fromEntries(
    values.arg!.map((kv) => {
      const i = kv.indexOf("=")
      if (i < 1) throw new Error(`--arg expects key=value, got "${kv}"`)
      return [kv.slice(0, i), kv.slice(i + 1)]
    }),
  )
  process.stdout.write((await portal.prompt(name, args)) + "\n")
}

async function discovery() {
  const res = await portal.get<Discovery>("/api/discovery")
  if (!res.ok) throw new PortalError("cannot fetch discovery", res.status, res.body)
  for (const r of res.body.repos) log(`repo ${r.id} — ${r.apps} apps, ${r.integrations} integrations (${r.scannedAt ?? "?"})`)
  for (const c of res.body.connectors) console.log(`${c.status.padEnd(12)} ${c.id.padEnd(16)} ${c.category.padEnd(14)} ${c.usages.map((u) => u.repoId).join(", ")}`)
}

/** Copies `.bodash` (or --from) into Postgres. Reads the files only; connections are not copied. */
async function store() {
  if (positionals[1] !== "import") throw new Error("usage: bodash store import [--from DIR] [--force]")
  const { createFileStore, findWorkspaceRoot, keyringFromEnv } = await import("@bodash/core/server")
  const { connectPostgresStore, ENV_DATABASE_URL, importStore } = await import("@bodash/store-postgres")
  const url = process.env[ENV_DATABASE_URL]
  if (!url) throw new Error(`${ENV_DATABASE_URL} is not set`)
  const dir = path.resolve(userCwd, values.from ?? path.join(findWorkspaceRoot(userCwd), ".bodash"))
  if (!existsSync(dir)) throw new Error(`no data directory at ${dir}`)
  const from = createFileStore(() => dir)
  // With an encryption key the credentials move too (encrypted); without one they stay where they are.
  const keyring = keyringFromEnv()
  const { store: to, db } = connectPostgresStore(url, keyring ? { keyring } : { connections: from.connections })
  try {
    log(`importing ${dir} → Postgres`)
    const r = await importStore(from, to, { force: values.force })
    if (keyring) {
      const found = await from.connections.list()
      for (const c of found) await to.connections.save(c)
      log(`✓ ${found.length} connection(s), encrypted`)
    }
    log(`✓ ${r.views} views, ${r.dashboardCards} dashboard cards, ${r.scans} scans, ${r.sandboxBlocks} sandbox blocks (${r.sandboxVersions} versions), ${r.dismissed} dismissed, ${r.repoConnections} repository picks`)
    for (const s of r.skipped) log(`  not copied: ${s}`)
  } finally {
    await db.close()
  }
}

/** Opens the database named by BODASH_DATABASE_URL for the commands that work on it directly. */
async function withDb<T>(fn: (db: import("@bodash/store-postgres").Db) => Promise<T>): Promise<T> {
  const { connectDb, ENV_DATABASE_URL, migrate } = await import("@bodash/store-postgres")
  const url = process.env[ENV_DATABASE_URL]
  if (!url) throw new Error(`${ENV_DATABASE_URL} is not set (run this where the instance's environment is, e.g. \`docker compose exec app bodash …\`)`)
  const db = connectDb(url, 2)
  try {
    await migrate(db)
    return await fn(db)
  } finally {
    await db.close()
  }
}

async function migrateCommand() {
  await withDb(async () => undefined)
  log("✓ database is up to date")
}

async function token() {
  const sub = positionals[1]
  const { parseScopes, DEFAULT_TOKEN_SCOPES } = await import("@bodash/core/server")
  const { createTokenStore } = await import("@bodash/store-postgres")
  await withDb(async (db) => {
    const tokens = createTokenStore(db)
    if (sub === "create") {
      const name = positionals[2]
      if (!name) throw new Error("usage: bodash token create <name> [--scopes a,b]")
      const scopes = values.scopes ? parseScopes(values.scopes) : DEFAULT_TOKEN_SCOPES
      const { secret } = await tokens.create(name, scopes)
      log(`✓ token "${name}" (${scopes.join(", ")}): shown once, store it safely`)
      console.log(secret)
    } else if (sub === "list") {
      for (const t of await tokens.list()) console.log(`${t.id}  ${t.name.padEnd(24)} ${t.scopes.join(",")}${t.revokedAt ? "  (revoked)" : ""}  last used ${t.lastUsedAt ?? "never"}`)
    } else if (sub === "revoke") {
      if (!positionals[2]) throw new Error("usage: bodash token revoke <id>")
      log((await tokens.revoke(positionals[2])) ? "✓ revoked" : "no such active token")
    } else throw new Error("usage: bodash token create <name> | list | revoke <id>")
  })
}

async function secrets() {
  if (positionals[1] !== "rotate") throw new Error("usage: bodash secrets rotate")
  const { keyringFromEnv } = await import("@bodash/core/server")
  const { createPostgresConnectionStore } = await import("@bodash/store-postgres")
  const ring = keyringFromEnv()
  if (!ring) throw new Error("BODASH_ENCRYPTION_KEY is not set")
  await withDb(async (db) => {
    const conns = createPostgresConnectionStore(db, ring)
    const n = await conns.rotate()
    log(`✓ re-encrypted ${n} connection(s) with key ${ring.currentId}`)
    log(`records per key: ${JSON.stringify(await conns.keyReport())} — when only ${ring.currentId} remains, remove BODASH_ENCRYPTION_KEYS_OLD and restart`)
  })
}

const installFlags = (): InstallFlags => ({
  dir: values.dir,
  port: values.port,
  url: values.url,
  telemetry: values.telemetry,
  noTelemetry: values["no-telemetry"],
  yes: values.yes,
  dryRun: values["dry-run"],
  to: values.to,
  force: values.force,
  image: values.image,
  skipTests: values["skip-tests"],
  cwd: userCwd,
  log,
})

/** The MCP server for Claude Code (stdio): `claude mcp add bodash -- npx -y @bodash-app/cli mcp`. Stays alive on stdin. */
async function mcp() {
  // In a BoDash project (.mcp.json holds no secret): the URL and token come from its .env.
  projectMcpEnv(process.cwd())
  await import("@bodash/mcp/run")
  await new Promise(() => {})
}

const commands: Record<string, () => Promise<void>> = {
  init: () => init(installFlags()),
  new: () => newProject(installFlags(), positionals[1]),
  dev: () => dev(installFlags()),
  deploy: () => deploy(installFlags()),
  blocks: async () => {
    if (positionals[1] !== "pull") throw new Error("usage: bodash blocks pull [--dir D]")
    await blocksPull(installFlags())
  },
  upgrade: async () => {
    const f = installFlags()
    const project = readProject(instanceDir(f))
    return project ? upgradeProject(f, project) : upgrade(f)
  },
  backup: async () => void backup(installFlags()),
  restore: () => restore(installFlags(), positionals[1]),
  mcp,
  scan,
  prompt,
  discovery,
  store,
  migrate: migrateCommand,
  token,
  secrets,
}
const command = commands[positionals[0] ?? ""]

if (positionals[0] === "version" || values.version) {
  console.log(CLI_VERSION)
  process.exit(0)
}

if (values.help || !command) {
  console.log(USAGE)
  process.exit(values.help ? 0 : 1)
}

command().catch((err: Error) => {
  log(`✗ ${err.message}`)
  process.exit(1)
})
