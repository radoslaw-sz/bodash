import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { PortalError, type createPortalClient, type SubmitScanResponse } from "@bodash/core"
import { CLI_VERSION } from "./version"

export interface ScanOptions {
  dir: string
  portal: ReturnType<typeof createPortalClient>
  /** Passed to the progress MCP server the agent runs. */
  token?: string
  claudeBin: string
  model?: string
  dryRun?: boolean
  /** Report live progress through the bodash MCP server (off: --no-progress). */
  progress: boolean
  log: (msg: string) => void
}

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

const PROGRESS_TOOL = "mcp__bodash__report_scan_progress"

/**
 * MCP config exposing the bodash server to the headless agent so it can
 * report live progress. From a checkout it runs the TypeScript
 * source; the published CLI runs itself with `mcp`.
 */
function progressMcpConfig(o: ScanOptions): string | undefined {
  const env = { BODASH_URL: o.portal.baseUrl, ...(o.token && { BODASH_TOKEN: o.token }) }
  // The published CLI carries the MCP server: run this very file with `mcp`.
  if (CLI_VERSION !== "dev") {
    return JSON.stringify({ mcpServers: { bodash: { command: process.execPath, args: [fileURLToPath(import.meta.url), "mcp"], env } } })
  }
  const root = fileURLToPath(new URL("../../../", import.meta.url))
  const tsx = path.join(root, "apps/mcp/node_modules/tsx/dist/cli.mjs")
  const src = path.join(root, "apps/mcp/src/index.ts")
  const args = existsSync(tsx) && existsSync(src) ? [tsx, src] : undefined
  if (!args) return undefined
  return JSON.stringify({ mcpServers: { bodash: { command: process.execPath, args, env } } })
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
async function warnWithoutProgress(o: ScanOptions, repoId: string | undefined, since: number) {
  const res = await o.portal.get("/api/scan/progress").catch(() => undefined)
  const list = res?.ok ? (res.body as { progress?: { repoId: string; events: { at: string }[] }[] }).progress : undefined
  if (!list) return // cannot tell
  const seen = list.find((p) => p.repoId === repoId)?.events.filter((e) => Date.parse(e.at) >= since).length ?? 0
  if (!seen) o.log("  ! no live progress reached BoDash: the agent's progress tool was unavailable (MCP server not connected?) or not called. The result is unaffected.")
}

/**
 * Headless discovery (\`bodash scan\`, and \`bodash new\` run in a repository): BoDash's scan prompt + ScanResult schema →
 * \`claude -p\` with read-only tools (and the progress tool, so the browser shows the scan live) → POST /api/scan.
 * Returns whether BoDash took the result.
 */
export async function runScan(o: ScanOptions): Promise<boolean> {
  const { dir, portal, log } = o
  if (!existsSync(dir)) throw new Error(`directory not found: ${dir}`)

  log(`→ fetching scan prompt and schema from ${portal.baseUrl}`)
  const [prompt, schemaRes] = await Promise.all([portal.prompt("scan-repo", { output: "stdout" }), portal.get("/api/schemas/scan-result")])
  if (!schemaRes.ok) throw new PortalError("cannot fetch ScanResult schema", schemaRes.status, schemaRes.body)
  // claude's validator does not ship the draft 2020-12 meta-schema; the schema itself is plain enough without it.
  const { $schema: _meta, ...schema } = schemaRes.body as Record<string, unknown>

  const mcpConfig = !o.progress || o.dryRun ? undefined : progressMcpConfig(o)
  const args = [
    "-p",
    "--output-format", "json",
    "--json-schema", JSON.stringify(schema),
    "--allowedTools", [...SCAN_ALLOWED_TOOLS, ...(mcpConfig ? [PROGRESS_TOOL] : [])].join(" "),
    ...(mcpConfig ? ["--mcp-config", mcpConfig] : []),
    "--disallowedTools", SCAN_DISALLOWED_TOOLS.join(" "),
    "--permission-mode", "dontAsk",
    "--strict-mcp-config",
    ...(o.model ? ["--model", o.model] : []),
  ]
  log(`→ scanning ${dir} with ${o.claudeBin} -p (read-only tools) — this can take a few minutes`)
  if (mcpConfig) log(`  live progress: ${portal.baseUrl}/repositories/add`)
  const startedAt = Date.now()
  const raw = await runClaude(o.claudeBin, args, prompt, dir)

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown }
  try {
    envelope = JSON.parse(raw)
  } catch {
    throw new Error(`unexpected output from claude (not JSON):\n${raw.slice(0, 2000)}`)
  }
  if (envelope.is_error || !envelope.structured_output) throw new Error(`claude did not return a structured result:\n${envelope.result ?? raw.slice(0, 2000)}`)
  const result = envelope.structured_output
  if (mcpConfig) await warnWithoutProgress(o, (result as { repo?: { id?: string } }).repo?.id, startedAt)
  if (o.dryRun) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n")
    return true
  }

  const res = await portal.post<SubmitScanResponse>("/api/scan", result)
  const body = res.body
  if (!body.ok) {
    log("✗ BoDash rejected the scan:")
    for (const e of body.errors) log(`  - ${e}`)
    process.stdout.write(JSON.stringify(result, null, 2) + "\n")
    process.exitCode = 2
    return false
  }
  const s = body.summary
  log(`✓ ${s.repo} submitted`)
  if (s.connected.length) log(`  connected: ${s.connected.join(", ")}`)
  if (s.available.length) log(`  available (enter credentials): ${s.available.join(", ")}`)
  if (s.proposed.length) log(`  proposed new connectors: ${s.proposed.join(", ")}`)
  if (s.unsupported.length) log(`  detected, no connector: ${s.unsupported.join(", ")}`)
  for (const w of body.warnings) log(`  ! ${w}`)
  log(`  → ${body.onboardingUrl}`)
  return true
}
