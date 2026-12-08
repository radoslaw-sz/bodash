import { randomBytes, timingSafeEqual } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { createPortalClient, DEFAULT_PORTAL_URL, mcpAddCommand } from "@bodash/core"
import { normalizeUrl, withLogin, withoutLogin } from "./config-files"
import { readConfig, writeConfig } from "./config"
import { openBrowser, type InstallFlags } from "./install"
import { parseEnv } from "./install-files"
import { CLI_VERSION } from "./version"

/**
 * `bodash login [url]`: this computer's CLI gets an API token for a BoDash, through the browser (loopback
 * redirect, as `gh auth login` does): a listener on 127.0.0.1, BoDash's /cli/authorize page, one click. The token
 * goes into the CLI's configuration file (`config.ts`, mode 600) — `bodash mcp` reads it there, so
 * `claude mcp add` holds only the URL. `--token-stdin` for a machine without a browser.
 */

export interface LoginFlags extends InstallFlags {
  tokenStdin?: boolean
  noDefault?: boolean
}

const LOGIN_TIMEOUT_MS = 5 * 60 * 1000
const cliPkg = () => (CLI_VERSION === "dev" ? "@bodash-app/cli" : `@bodash-app/cli@${CLI_VERSION}`)

/** The instance to log in to: the argument, else the default one, else the instance of the project here (--dir or the current directory). */
function targetUrl(f: InstallFlags, arg: string | undefined): string {
  if (arg) return arg
  const def = readConfig(f.log).default
  if (def) return def
  const envFile = path.join(path.resolve(f.cwd, f.dir ?? "."), ".env")
  if (existsSync(envFile)) {
    const url = parseEnv(readFileSync(envFile, "utf8")).BODASH_URL
    if (url) return url
  }
  return DEFAULT_PORTAL_URL
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

const PAGE = (msg: string) =>
  `<!doctype html><meta charset="utf-8"><title>BoDash CLI</title><style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}</style><p>${msg}</p>`

type Answer = { token: string } | { open: true } | { denied: true }

/** Waits for BoDash's answer on 127.0.0.1: a POSTed token, or a redirect saying "denied" / "no auth". */
function listen(state: string): Promise<{ port: number; answer: Promise<Answer>; close: () => void }> {
  return new Promise((resolveListen, rejectListen) => {
    let settle: (a: Answer) => void
    let fail: (e: Error) => void
    const answer = new Promise<Answer>((res, rej) => {
      settle = res
      fail = rej
    })
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1")
      const reply = (status: number, msg: string) => {
        res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
        res.end(PAGE(msg))
      }
      if (url.pathname !== "/callback") return reply(404, "Not found.")
      const handle = (p: URLSearchParams) => {
        if (!same(p.get("state") ?? "", state)) return reply(400, "This answer is not for this <code>bodash login</code>. Run it again.")
        if (p.get("error") === "denied") {
          reply(200, "Cancelled. You can close this tab.")
          return settle({ denied: true })
        }
        if (p.get("open") === "1") {
          reply(200, "Done: this BoDash needs no token. You can close this tab.")
          return settle({ open: true })
        }
        const token = p.get("token") ?? ""
        if (!/^bdsh_[A-Za-z0-9_-]{20,}$/.test(token)) return reply(400, "BoDash sent no token. Run <code>bodash login</code> again.")
        reply(200, "The CLI is signed in. You can close this tab and go back to the terminal.")
        settle({ token })
      }
      if (req.method === "POST") {
        let body = ""
        req.setEncoding("utf8")
        req.on("data", (c: string) => {
          body += c
          if (body.length > 10_000) req.destroy()
        })
        req.on("end", () => handle(new URLSearchParams(body)))
      } else handle(url.searchParams)
    })
    server.on("error", rejectListen)
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as { port: number }).port
      const timer = setTimeout(() => fail(new Error("no answer from the browser within 5 minutes. Run `bodash login` again, or use --token-stdin.")), LOGIN_TIMEOUT_MS)
      const close = () => {
        clearTimeout(timer)
        server.close()
        server.closeAllConnections()
      }
      resolveListen({ port, answer, close })
    })
  })
}

async function readStdin(): Promise<string> {
  let s = ""
  for await (const chunk of process.stdin) s += chunk
  return s.trim()
}

/** Checks the token against the instance, saves it, prints the MCP command (without a secret). */
export async function saveLogin(f: InstallFlags, url: string, token: string | undefined, o: { makeDefault?: boolean } = {}) {
  if (token) {
    const res = await createPortalClient(url, { token }).get("/api/views")
    if (!res.ok) throw new Error(`BoDash at ${url} refused the token (HTTP ${res.status}).`)
  }
  const file = writeConfig(withLogin(readConfig(f.log), url, token, o))
  f.log(`✓ ${token ? "signed in to" : "saved"} ${normalizeUrl(url)} (${file}, readable by you only)`)
  return file
}

export async function login(f: LoginFlags, arg: string | undefined) {
  const url = targetUrl(f, arg).replace(/\/$/, "")
  normalizeUrl(url)
  const portal = createPortalClient(url)
  await portal.checkCompatible()
  const makeDefault = !f.noDefault

  if (f.tokenStdin) {
    const token = await readStdin()
    if (!token) throw new Error("no token on stdin (create one in BoDash › API tokens)")
    await saveLogin(f, url, token, { makeDefault })
  } else {
    const state = randomBytes(32).toString("base64url")
    const { port, answer, close } = await listen(state)
    const q = new URLSearchParams({ port: String(port), state, name: os.hostname() })
    const link = `${url}/cli/authorize?${q}`
    f.log(`→ authorize this computer in the browser (sign in to BoDash if asked):\n  ${link}`)
    openBrowser(link)
    let a: Answer
    try {
      a = await answer
    } finally {
      close()
    }
    if ("denied" in a) throw new Error("cancelled in the browser")
    await saveLogin(f, url, "token" in a ? a.token : undefined, { makeDefault })
  }
  f.log(`
Connect Claude Code (no secret in it: \`bodash mcp\` reads the token from the file above):
  ${mcpAddCommand({ url, pkg: cliPkg() })}`)
}

export function logout(f: InstallFlags, arg: string | undefined) {
  const cfg = readConfig(f.log)
  const url = arg ?? cfg.default
  if (!url) throw new Error("not signed in to any BoDash")
  const key = normalizeUrl(url)
  if (!cfg.instances[key]) throw new Error(`not signed in to ${key}`)
  writeConfig(withoutLogin(cfg, key))
  f.log(`✓ signed out of ${key}. The token still works until you revoke it in BoDash › API tokens.`)
}
