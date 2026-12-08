import os from "node:os"
import path from "node:path"

/**
 * The CLI's own configuration (`bodash login`): which BoDash instances this machine talks to, with the API
 * token for each. One file, mode 600, outside any repository — so a token never sits in `~/.claude.json`
 * (`claude mcp add` keeps only the URL) nor in the shell profile. Pure functions; the file is read and written
 * in `config.ts`.
 */

export interface InstanceLogin {
  /** Absent when the instance runs without auth (`BODASH_AUTH=disabled`, `pnpm dev`). */
  token?: string
  savedAt: string
  /** The BoDash project of this instance on this computer (`bodash new`): commands run from elsewhere use it. */
  dir?: string
}

export interface CliConfig {
  /** The instance used when nothing names one. */
  default?: string
  instances: Record<string, InstanceLogin>
}

export const emptyConfig = (): CliConfig => ({ instances: {} })

/** `${XDG_CONFIG_HOME:-~/.config}/bodash/config.json` (on Windows `%APPDATA%\bodash\config.json`). */
export function configPath(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.XDG_CONFIG_HOME || (process.platform === "win32" && env.APPDATA) || path.join(os.homedir(), ".config")
  return path.join(base, "bodash", "config.json")
}

/** The key an instance is stored under: its origin, `127.0.0.1` and `localhost` being the same machine. */
export function normalizeUrl(url: string): string {
  let u: URL
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `http://${url}`)
  } catch {
    throw new Error(`not a URL: ${url}`)
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error(`BoDash is reached over http(s), not ${u.protocol} (${url})`)
  if (u.hostname === "127.0.0.1" || u.hostname === "[::1]") u.hostname = "localhost"
  return u.origin
}

export function parseConfig(text: string): CliConfig {
  const raw = JSON.parse(text) as Partial<CliConfig>
  const instances: Record<string, InstanceLogin> = {}
  for (const [url, v] of Object.entries(raw.instances ?? {})) {
    if (!v || typeof v !== "object") continue
    instances[url] = {
      ...(typeof v.token === "string" && v.token && { token: v.token }),
      savedAt: String(v.savedAt ?? ""),
      ...(typeof v.dir === "string" && v.dir && { dir: v.dir }),
    }
  }
  return { ...(typeof raw.default === "string" && raw.default && { default: raw.default }), instances }
}

/** A new login for `url`; the project dir it had stays unless `o.dir` replaces it (`bodash login` knows none). */
export function withLogin(cfg: CliConfig, url: string, token: string | undefined, o: { makeDefault?: boolean; now?: Date; dir?: string } = {}): CliConfig {
  const key = normalizeUrl(url)
  const dir = o.dir ?? cfg.instances[key]?.dir
  const instances = { ...cfg.instances, [key]: { ...(token && { token }), savedAt: (o.now ?? new Date()).toISOString(), ...(dir && { dir }) } }
  return { ...cfg, instances, ...((o.makeDefault ?? true) || !cfg.default ? { default: key } : {}) }
}

export function withoutLogin(cfg: CliConfig, url: string): CliConfig {
  const key = normalizeUrl(url)
  const { [key]: _gone, ...instances } = cfg.instances
  const fallback = Object.keys(instances)[0]
  return { instances, ...(cfg.default && cfg.default !== key ? { default: cfg.default } : fallback ? { default: fallback } : {}) }
}

/** An empty variable is not set: the plugin passes `${BODASH_URL:-}`. */
const given = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined)

/**
 * The instance and token a command uses: what it is given (flag or environment) wins; else the saved login
 * for that URL; with no URL, the default instance. The token from the file is used only for its own instance,
 * never sent to another URL.
 */
export function resolveConnection(o: { url?: string; token?: string }, cfg: CliConfig | undefined): { url?: string; token?: string } {
  const url = given(o.url)
  const token = given(o.token)
  if (url) {
    if (token) return { url, token }
    let key: string | undefined
    try {
      key = normalizeUrl(url)
    } catch {
      return { url }
    }
    return { url, ...(cfg?.instances[key]?.token && { token: cfg.instances[key]!.token }) }
  }
  const def = cfg?.default
  if (!def) return token ? { token } : {}
  return { url: def, ...((token ?? cfg.instances[def]?.token) && { token: token ?? cfg.instances[def]!.token }) }
}

/** The project dir saved for an instance (`url`), else for the default one. */
export function savedProjectDir(cfg: CliConfig | undefined, url?: string): string | undefined {
  if (!cfg) return undefined
  let key = cfg.default
  if (url) {
    try {
      key = normalizeUrl(url)
    } catch {
      return undefined
    }
  }
  return key ? cfg.instances[key]?.dir : undefined
}
