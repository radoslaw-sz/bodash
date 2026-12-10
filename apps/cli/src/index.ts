/**
 * bodash CLI.
 *
 *   bodash new [namespace]  a BoDash project (this directory or ~/bodash, asked): docker-compose.yml + .env with generated secrets, room for your own connectors and sandbox blocks; starts it on a free port, signs this computer in, opens a sign-in link, connects Claude Code and scans the repository it was run in (asked first)
 *   bodash open             open the project's instance in the browser, signed in (a one-time link)
 *   bodash login [url] | logout [url]   this computer's CLI gets a token for a BoDash through the browser (kept in ~/.config/bodash/config.json)
 *   bodash dev | deploy     a second instance that reloads your connectors | bundle them and restart the instance
 *   bodash blocks pull      save the instance's sandbox blocks into sandbox-blocks/
 *   bodash upgrade          back up, check the image runs the project's connectors, then move to this CLI's version (or --to)
 *   bodash backup | restore <file>   pg_dump + the .env, kept in separate files
 *   (project commands: --dir, else the current directory, else the project `new` made on this computer)
 *   bodash mcp              the MCP server for Claude Code (stdio); BODASH_URL / BODASH_TOKEN, else the project's .env, else `bodash login`
 *   bodash scan [dir]       headless discovery: Portal prompt + JSON schema → `claude -p` → POST /api/scan
 *   bodash prompt <name>    print a rendered Portal prompt (for agents without MCP, or to paste)
 *   bodash discovery        print the merged discovery (connected / available / proposed)
 *   bodash store import     copy the local data (.bodash) into the Postgres store (BODASH_DATABASE_URL)
 *   bodash migrate          apply database migrations (also done at start-up)
 *   bodash token create|list|revoke   API tokens (run where BODASH_DATABASE_URL is set, e.g. in the container)
 *   bodash user list|invite|set-role|reset-link   accounts and roles, directly on the database (run where BODASH_DATABASE_URL is set; also the way back in when nobody can sign in)
 *   bodash sign-in disable|enable github   turn GitHub sign-in off (or on) straight on the database
 *   bodash secrets rotate   re-encrypt stored credentials with the current BODASH_ENCRYPTION_KEY
 *
 * The CLI contains no AI logic: the prompt and schema come from the Portal,
 * the model runs inside Claude Code.
 */
import { existsSync } from "node:fs"
import path from "node:path"
import { parseArgs } from "node:util"
import { type InstallFlags } from "./install"
import { resolveConnection, savedProjectDir } from "./config-files"
import { readConfig } from "./config"
import { login, logout } from "./login"
import { backupProject, blocksPull, deploy, dev, newProject, open, projectMcpEnv, requireProject, restoreProject, upgradeProject } from "./project"
import { runScan } from "./scan"
import { CLI_VERSION } from "./version"
import { createPortalClient, PortalError, type Discovery } from "@bodash/core"

const USAGE = `Usage:
  bodash new [namespace] [--namespace NS] [--dir D] [--port N] [--url URL] [--telemetry | --no-telemetry] [--no-mcp] [--no-scan] [--yes] [--dry-run]
  bodash open [--dir D]
  bodash login [url] [--token-stdin] [--no-default]
  bodash logout [url]
  bodash dev [--dir D] [--port N]
  bodash deploy [--dir D] [--skip-tests] [--image TAG]
  bodash blocks pull [--dir D]
  bodash upgrade [--dir D] [--to VERSION] [--force] [--dry-run]
  bodash backup [--dir D]
  bodash restore <backup.sql> [--dir D] [--yes]
  bodash mcp
  bodash scan [dir] [--portal URL] [--dry-run] [--no-progress] [--model M] [--claude-bin PATH]
  bodash prompt <name> [--arg key=value ...] [--portal URL]
  bodash discovery [--portal URL]
  bodash store import [--from DIR] [--force]
  bodash migrate
  bodash token create <name> [--scopes read,views:write,data:read,scan:write] | list | revoke <id>
  bodash user list | invite [--role viewer|editor|admin|owner] [--email E] | set-role <email> <role> | reset-link <email>
  bodash sign-in disable|enable github
  bodash secrets rotate

Project commands use --dir, else the current directory, else the project \`new\` made on this computer.
Env: DO_NOT_TRACK=1 (no usage ping), BODASH_URL and BODASH_TOKEN (default: what \`bodash login\` saved, else http://localhost:3000), BODASH_DATABASE_URL (store import, migrate, token, secrets)`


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
    role: { type: "string" },
    email: { type: "string" },
    dir: { type: "string" },
    namespace: { type: "string" },
    port: { type: "string" },
    url: { type: "string" },
    to: { type: "string" },
    image: { type: "string" },
    "skip-tests": { type: "boolean", default: false },
    "token-stdin": { type: "boolean", default: false },
    "no-mcp": { type: "boolean", default: false },
    "no-scan": { type: "boolean", default: false },
    "no-default": { type: "boolean", default: false },
    telemetry: { type: "boolean", default: false },
    "no-telemetry": { type: "boolean", default: false },
    yes: { type: "boolean", short: "y", default: false },
    help: { type: "boolean", short: "h", default: false },
    version: { type: "boolean", short: "v", default: false },
  },
})

/** The instance commands talk to: --portal / BODASH_URL / BODASH_TOKEN, else what `bodash login` saved. */
const conn = resolveConnection({ url: values.portal ?? process.env.BODASH_URL, token: process.env.BODASH_TOKEN }, readConfig())
const portal = createPortalClient(conn.url, { token: conn.token })
const log = (msg: string) => process.stderr.write(msg + "\n")
/** pnpm runs root scripts from the workspace root; INIT_CWD is where the user typed the command. */
const userCwd = process.env.INIT_CWD ?? process.cwd()

async function scan() {
  await runScan({ dir: path.resolve(userCwd, positionals[1] ?? "."), portal, token: conn.token, claudeBin: values["claude-bin"]!, model: values.model, dryRun: values["dry-run"], progress: !values["no-progress"], log })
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

/** Accounts straight on the database: the instance operator's way to the first owner, and back in after a lock-out. */
async function user() {
  const sub = positionals[1]
  const { isRole } = await import("@bodash/core/server")
  const { breakGlassActor, createUserStore, UserError } = await import("@bodash/store-postgres")
  const base = (values.url ?? process.env.BODASH_URL ?? conn.url ?? "http://localhost:3000").replace(/\/$/, "")
  await withDb(async (db) => {
    const users = createUserStore(db)
    const actor = breakGlassActor()
    try {
      if (sub === "list") {
        for (const m of await users.list()) {
          const identities = (await users.identities.list(m.id)).map((i) => `  ${i.provider} @${i.login ?? i.subject}`).join("")
          console.log(`${m.email.padEnd(32)} ${m.role.padEnd(7)} ${m.name}${m.disabled ? "  (disabled)" : ""}  last seen ${m.lastSeenAt ?? "never"}${identities}`)
        }
      } else if (sub === "invite") {
        const role = values.role ?? "viewer"
        if (!isRole(role)) throw new Error("--role must be viewer, editor, admin or owner")
        const { secret, invite } = await users.invites.create(actor, { role, email: values.email })
        await users.audit.record({ actorId: actor.id, action: "invite.create", target: invite.id, data: { role, email: values.email ?? null, via: "cli" } })
        log(`✓ invitation as ${role}${values.email ? ` for ${values.email}` : ""}, valid 7 days: shown once`)
        console.log(`${base}/invite/${secret}`)
      } else if (sub === "set-role") {
        const [, , email, role] = positionals
        if (!email || !isRole(role)) throw new Error("usage: bodash user set-role <email> <viewer|editor|admin|owner>")
        const m = await users.byEmail(email)
        if (!m) throw new Error(`no account for ${email}`)
        const done = await users.setRole(actor, m.id, role)
        await users.audit.record({ actorId: actor.id, action: "user.role", target: m.id, data: { from: m.role, to: done.role, via: "cli" } })
        log(`✓ ${email} is ${done.role}`)
      } else if (sub === "reset-link") {
        const email = positionals[2]
        const m = email ? await users.byEmail(email) : null
        if (!m) throw new Error("usage: bodash user reset-link <email> (an existing account)")
        const { secret } = await users.invites.create(actor, { kind: "reset", userId: m.id })
        await users.audit.record({ actorId: actor.id, action: "user.reset-link", target: m.id, data: { via: "cli" } })
        log("✓ password reset link, valid 7 days: shown once")
        console.log(`${base}/invite/${secret}`)
      } else throw new Error("usage: bodash user list | invite [--role R] [--email E] | set-role <email> <role> | reset-link <email>")
    } catch (e) {
      if (e instanceof UserError) throw new Error(e.message)
      throw e
    }
  })
}

/** The way back in when the GitHub App (or GitHub) breaks sign-in: straight on the database. */
async function signIn() {
  const [, action, provider] = positionals
  if ((action !== "disable" && action !== "enable") || provider !== "github") throw new Error("usage: bodash sign-in disable|enable github")
  const { createSignInStore, createUserStore } = await import("@bodash/store-postgres")
  await withDb(async (db) => {
    await createSignInStore(db).setDisabled(null, action === "disable")
    await createUserStore(db).audit.record({ action: `signin.github.${action}`, target: "github", data: { via: "cli" } })
    log(`✓ GitHub sign-in ${action}d`)
  })
}

async function secrets() {
  if (positionals[1] !== "rotate") throw new Error("usage: bodash secrets rotate")
  const { keyringFromEnv } = await import("@bodash/core/server")
  const { createPostgresConnectionStore, createSignInStore } = await import("@bodash/store-postgres")
  const ring = keyringFromEnv()
  if (!ring) throw new Error("BODASH_ENCRYPTION_KEY is not set")
  await withDb(async (db) => {
    const conns = createPostgresConnectionStore(db, ring)
    const n = await conns.rotate()
    const signIn = await createSignInStore(db, ring).rotate()
    if (signIn) log(`✓ re-encrypted the sign-in provider's secrets (${signIn})`)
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
  noMcp: values["no-mcp"],
  noScan: values["no-scan"],
  namespace: values.namespace,
  cwd: userCwd,
  log,
})

/** The MCP server for Claude Code (stdio): `claude mcp add -s user bodash -- npx -y @bodash-app/cli mcp`. Stays alive on stdin. */
async function mcp() {
  // Where the token comes from, so a 401 says what to fix: the MCP entry's BODASH_TOKEN, a project's .env, the login.
  const fromEntry = !!process.env.BODASH_TOKEN?.trim()
  // In a BoDash project: the URL and token come from its .env.
  projectMcpEnv(process.cwd())
  const fromProject = !fromEntry && !!process.env.BODASH_TOKEN?.trim()
  // Elsewhere from `bodash login` (`claude mcp add` and the plugin hold only the URL, or nothing).
  const cfg = readConfig()
  const c = resolveConnection({ url: process.env.BODASH_URL, token: process.env.BODASH_TOKEN }, cfg)
  if (c.url) process.env.BODASH_URL = c.url
  else delete process.env.BODASH_URL
  if (c.token) process.env.BODASH_TOKEN = c.token
  else delete process.env.BODASH_TOKEN
  if (c.token) process.env.BODASH_TOKEN_SOURCE = fromEntry ? "entry" : fromProject ? "project" : "login"
  // Where this instance's project is on this computer: the MCP server names it in build-connector.
  const dir = process.env.BODASH_PROJECT_DIR?.trim() || savedProjectDir(cfg, c.url)
  if (dir) process.env.BODASH_PROJECT_DIR = dir
  await import("@bodash/mcp/run")
  await new Promise(() => {})
}

const commands: Record<string, () => Promise<void>> = {
  open: () => open(installFlags()),
  login: () => login({ ...installFlags(), tokenStdin: values["token-stdin"], noDefault: values["no-default"] }, positionals[1]),
  logout: async () => logout(installFlags(), positionals[1]),
  new: () => newProject(installFlags(), positionals[1]),
  dev: () => dev(installFlags()),
  deploy: () => deploy(installFlags()),
  blocks: async () => {
    if (positionals[1] !== "pull") throw new Error("usage: bodash blocks pull [--dir D]")
    await blocksPull(installFlags())
  },
  upgrade: async () => {
    const f = installFlags()
    return upgradeProject(f, requireProject(f))
  },
  backup: async () => backupProject(installFlags()),
  restore: () => restoreProject(installFlags(), positionals[1]),
  mcp,
  scan,
  prompt,
  discovery,
  store,
  migrate: migrateCommand,
  token,
  user,
  "sign-in": signIn,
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
