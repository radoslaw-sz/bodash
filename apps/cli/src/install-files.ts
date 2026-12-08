import { randomBytes } from "node:crypto"
import os from "node:os"
import path from "node:path"
import { mcpAddCommand as mcpAdd } from "@bodash/core"

/**
 * The instance's secrets and `.env`, the edits `upgrade` makes and the choices `new` makes — pure
 * functions, so they are tested without Docker.
 */

export const DEFAULT_IMAGE_ORG = "radoslaw-sz"

export interface Secrets {
  pgPassword: string
  adminPassword: string
  authSecret: string
  encryptionKey: string
}

export const generateSecrets = (): Secrets => ({
  pgPassword: randomBytes(16).toString("hex"),
  adminPassword: randomBytes(15).toString("base64url"),
  authSecret: randomBytes(32).toString("base64"),
  encryptionKey: randomBytes(32).toString("base64"),
})

/** The image tag for a CLI version: a checkout ("dev") has no release, so it follows `latest`. */
export const imageTag = (cliVersion: string) => (cliVersion === "dev" ? "latest" : cliVersion)

export interface EnvOptions {
  url: string
  version: string
  telemetry: boolean
  /** The project's namespace: BoDash offers `build-connector <namespace>.<id>` for a proposed connector. */
  namespace?: string
}

export function renderEnv(o: EnvOptions, s: Secrets): string {
  return `# Written by \`bodash new\`. Back this file up SEPARATELY from the database dump:
# the dump without the key cannot be read, the key with the dump is everything an attacker needs.
BODASH_VERSION=${o.version}
BODASH_URL=${o.url}
${o.namespace ? `BODASH_NAMESPACE=${o.namespace}\n` : ""}PG_PASSWORD=${s.pgPassword}
BODASH_ADMIN_PASSWORD=${s.adminPassword}
BODASH_AUTH_SECRET=${s.authSecret}
BODASH_ENCRYPTION_KEY=${s.encryptionKey}
# While rotating the key: the previous one(s), comma separated (docs/DEPLOY.md).
# BODASH_ENCRYPTION_KEYS_OLD=
BODASH_TELEMETRY=${o.telemetry ? "1" : "0"}
`
}

/** `KEY=value` lines (comments and blanks skipped). */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
    if (m) out[m[1]!] = m[2]!
  }
  return out
}

/** Sets (or appends) one variable, leaving everything else — comments included — as it was. */
export function setEnvVar(text: string, key: string, value: string): string {
  const re = new RegExp(`^${key}=.*$`, "m")
  return re.test(text) ? text.replace(re, `${key}=${value}`) : `${text.replace(/\n?$/, "\n")}${key}=${value}\n`
}

export const publicUrl = (port: number) => `http://localhost:${port}`

/** Without a token: \`bodash mcp\` reads it from the CLI's configuration (\`bodash login\`), so none sits in ~/.claude.json. */
export function mcpAddCommand(o: { url: string; token?: string; cliVersion: string }): string {
  return mcpAdd({ url: o.url, token: o.token, pkg: o.cliVersion === "dev" ? "@bodash-app/cli" : `@bodash-app/cli@${o.cliVersion}` })
}

/** What the daily anonymous ping contains, in words — shown by `new` before it asks (docs/TELEMETRY.md). */
export const TELEMETRY_SUMMARY = [
  "a random instance id (not derived from anything about you)",
  "the BoDash version",
  "counts: repositories, views, connections per built-in integration (e.g. github: 1)",
  "nothing else: no names, URLs, repository names, credentials or IP addresses are stored",
]

/**
 * The anonymous ping: an explicit flag wins; DO_NOT_TRACK turns it off; on a terminal the question defaults
 * to yes; without one (CI, scripts) or with --yes nobody sees the question, so it stays off.
 */
export function telemetryChoice(i: { telemetry?: boolean; noTelemetry?: boolean; doNotTrack?: string; interactive: boolean; yes?: boolean }): boolean | "ask" {
  if (i.telemetry) return true
  if (i.noTelemetry) return false
  if (i.doNotTrack && !/^(0|false)$/i.test(i.doNotTrack.trim())) return false
  if (!i.interactive || i.yes) return false
  return "ask"
}

/**
 * Where `new` puts the project by default: the current directory only when it is empty and not inside a git
 * work tree (no nested repository in someone's app or monorepo), else ~/bodash — with the reason.
 */
export function defaultLocation(i: { empty: boolean; repo?: string }): { where: "here" | "home"; why?: string } {
  if (i.repo) return { where: "home", why: `this directory is inside the git repository ${i.repo}` }
  if (!i.empty) return { where: "home", why: "this directory is not empty" }
  return { where: "here" }
}

/** What `new` does after the instance is up (`newFollowUps`). */
export interface FollowUpInput {
  /** A terminal to ask on. */
  interactive: boolean
  /** --yes: take the default answers (yes). */
  yes: boolean
  noMcp: boolean
  noScan: boolean
  /** `claude` is on the PATH. */
  hasClaude: boolean
  /** Claude Code already has a server named bodash for this instance and this CLI version (left alone). */
  mcpExists: boolean
  /** It has one, but for another URL or another CLI version (e.g. from an older install): offered to replace. */
  mcpStale?: boolean
  /** The git repository `new` was run in, if any (not the project itself). */
  repo?: string
}

export interface FollowUps {
  mcp: "add" | "ask" | "exists" | "replace" | "ask-replace" | "print"
  scan: "run" | "ask" | "skip"
}

/** Connect Claude Code and scan the repository by itself, asking first on a terminal; without one only with --yes. */
export function newFollowUps(i: FollowUpInput): FollowUps {
  const auto = i.yes ? "yes" : i.interactive ? "ask" : "no"
  const mcp =
    i.noMcp || !i.hasClaude
      ? "print"
      : i.mcpExists
        ? "exists"
        : i.mcpStale
          ? auto === "yes" ? "replace" : auto === "ask" ? "ask-replace" : "print"
          : auto === "yes" ? "add" : auto === "ask" ? "ask" : "print"
  const scan = i.noScan || !i.hasClaude || !i.repo ? "skip" : auto === "yes" ? "run" : auto === "ask" ? "ask" : "skip"
  return { mcp, scan }
}

/**
 * Does `claude mcp get bodash` describe the server `new` would add (this instance's URL, this CLI version)?
 * `null` when the output names no server.
 */
export function mcpEntryFits(getOutput: string, o: { url: string; pkg: string }): boolean | null {
  const args = getOutput.match(/^\s*Args:\s*(.*)$/m)?.[1]
  if (args === undefined) return null
  const url = getOutput.match(/BODASH_URL=(\S+)/)?.[1]
  return sameUrl(url, o.url) && args.split(/\s+/).includes(o.pkg)
}

/** Same origin, `localhost` and `127.0.0.1` being one. */
function sameUrl(a: string | undefined, b: string): boolean {
  const norm = (u: string) => {
    try {
      const x = new URL(u)
      if (x.hostname === "127.0.0.1" || x.hostname === "[::1]") x.hostname = "localhost"
      return x.origin
    } catch {
      return u
    }
  }
  return !!a && norm(a) === norm(b)
}

/** Claude Code's own configuration file: $CLAUDE_CONFIG_DIR/.claude.json, else ~/.claude.json. */
export const claudeConfigFile = (env: NodeJS.ProcessEnv = process.env) => path.join(env.CLAUDE_CONFIG_DIR?.trim() || os.homedir(), ".claude.json")

export interface ShadowingEntry {
  /** The repository the local-scope entry belongs to. */
  dir: string
  why: string
}

interface McpEntry {
  args?: unknown
  env?: Record<string, unknown>
}

/**
 * Local-scope `bodash` servers in Claude Code's configuration (one per repository, under `projects`) that are
 * not this one: in their repository they win over the user-scope server `new` registers, so Claude Code would
 * talk to another BoDash, an older CLI, or with a token written into the entry (often revoked by now).
 */
export function shadowingEntries(config: unknown, o: { url: string; pkg: string }): ShadowingEntry[] {
  const projects = (config as { projects?: Record<string, { mcpServers?: Record<string, McpEntry> }> } | null)?.projects ?? {}
  const out: ShadowingEntry[] = []
  for (const [dir, p] of Object.entries(projects)) {
    const e = p?.mcpServers?.bodash
    if (!e) continue
    const args = Array.isArray(e.args) ? e.args.map(String) : []
    const env = e.env ?? {}
    const why = [
      typeof env.BODASH_TOKEN === "string" && env.BODASH_TOKEN && "a token written into the entry",
      !sameUrl(typeof env.BODASH_URL === "string" ? env.BODASH_URL : undefined, o.url) && `another URL (${String(env.BODASH_URL ?? "none")})`,
      !args.includes(o.pkg) && `another CLI (${args.find((a) => a.startsWith("@bodash-app/cli")) ?? args.join(" ")})`,
    ].filter(Boolean)
    if (why.length) out.push({ dir, why: why.join(", ") })
  }
  return out
}

/** Which Claude Code configuration `claude mcp add -s user` writes to: $CLAUDE_CONFIG_DIR, else the default. */
export const claudeConfigLabel = (env: NodeJS.ProcessEnv = process.env) =>
  env.CLAUDE_CONFIG_DIR?.trim() ? `${env.CLAUDE_CONFIG_DIR.trim()}/.claude.json (CLAUDE_CONFIG_DIR)` : "~/.claude.json"
