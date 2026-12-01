/**
 * bodash CLI.
 *
 *   bodash scan [dir]       headless discovery: Portal prompt + JSON schema → `claude -p` → POST /api/scan
 *   bodash prompt <name>    print a rendered Portal prompt (for agents without MCP, or to paste)
 *   bodash discovery        print the merged discovery (connected / available / proposed)
 *   bodash store import     copy the local data (.bodash) into the Postgres store (BODASH_DATABASE_URL)
 *
 * The CLI contains no AI logic: the prompt and schema come from the Portal,
 * the model runs inside Claude Code.
 */
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { createPortalClient, PortalError, type Discovery, type SubmitScanResponse } from "@bodash/core"

const USAGE = `Usage:
  bodash scan [dir] [--portal URL] [--dry-run] [--no-progress] [--model M] [--claude-bin PATH]
  bodash prompt <name> [--arg key=value ...] [--portal URL]
  bodash discovery [--portal URL]
  bodash store import [--from DIR] [--force]

Env: BODASH_URL (default http://localhost:3000), BODASH_DATABASE_URL (store import)`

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
    help: { type: "boolean", short: "h", default: false },
  },
})

const portal = createPortalClient(values.portal ?? process.env.BODASH_URL)
const log = (msg: string) => process.stderr.write(msg + "\n")
/** pnpm runs root scripts from the workspace root; INIT_CWD is where the user typed the command. */
const userCwd = process.env.INIT_CWD ?? process.cwd()

const PROGRESS_TOOL = "mcp__bodash__report_scan_progress"

/**
 * MCP config exposing the bodash server to the headless agent so it can
 * report live progress. Prefers the TypeScript source (always current), falls
 * back to the bundled plugin server.
 */
function progressMcpConfig(): string | undefined {
  const root = fileURLToPath(new URL("../../../", import.meta.url))
  const tsx = path.join(root, "apps/mcp/node_modules/tsx/dist/cli.mjs")
  const src = path.join(root, "apps/mcp/src/index.ts")
  const bundle = path.join(root, "plugins/bodash/dist/mcp.mjs")
  const args = existsSync(tsx) && existsSync(src) ? [tsx, src] : existsSync(bundle) ? [bundle] : undefined
  if (!args) return undefined
  return JSON.stringify({ mcpServers: { bodash: { command: process.execPath, args, env: { BODASH_URL: portal.baseUrl } } } })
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
  const raw = await runClaude(values["claude-bin"]!, args, prompt, dir)

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown; total_cost_usd?: number }
  try {
    envelope = JSON.parse(raw)
  } catch {
    throw new Error(`unexpected output from claude (not JSON):\n${raw.slice(0, 2000)}`)
  }
  if (envelope.is_error || !envelope.structured_output) throw new Error(`claude did not return a structured result:\n${envelope.result ?? raw.slice(0, 2000)}`)
  if (envelope.total_cost_usd !== undefined) log(`  cost: $${envelope.total_cost_usd.toFixed(4)}`)

  const result = envelope.structured_output
  if (values["dry-run"]) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n")
    return
  }

  const res = await portal.post<SubmitScanResponse>("/api/scan", result)
  const body = res.body
  if (!body.ok) {
    log("✗ Portal rejected the scan:")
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
  const { createFileStore, findWorkspaceRoot } = await import("@bodash/core/server")
  const { connectPostgresStore, ENV_DATABASE_URL, importStore } = await import("@bodash/store-postgres")
  const url = process.env[ENV_DATABASE_URL]
  if (!url) throw new Error(`${ENV_DATABASE_URL} is not set`)
  const dir = path.resolve(userCwd, values.from ?? path.join(findWorkspaceRoot(userCwd), ".bodash"))
  if (!existsSync(dir)) throw new Error(`no data directory at ${dir}`)
  const from = createFileStore(() => dir)
  const { store: to, db } = connectPostgresStore(url, { connections: from.connections })
  try {
    log(`importing ${dir} → Postgres`)
    const r = await importStore(from, to, { force: values.force })
    log(`✓ ${r.views} views, ${r.dashboardCards} dashboard cards, ${r.scans} scans, ${r.sandboxBlocks} sandbox blocks (${r.sandboxVersions} versions), ${r.dismissed} dismissed, ${r.repoConnections} repository picks`)
    for (const s of r.skipped) log(`  not copied: ${s}`)
  } finally {
    await db.close()
  }
}

const commands: Record<string, () => Promise<void>> = { scan, prompt, discovery, store }
const command = commands[positionals[0] ?? ""]

if (values.help || !command) {
  console.log(USAGE)
  process.exit(values.help ? 0 : 1)
}

command().catch((err: Error) => {
  log(`✗ ${err.message}`)
  process.exit(1)
})
