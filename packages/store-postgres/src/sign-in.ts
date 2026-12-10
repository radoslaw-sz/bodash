import { DEFAULT_WORKSPACE_ID, needsRotation, open, ROLE_RANK, seal, type Keyring, type Role } from "@bodash/core/server"
import type { Db, Queryable } from "./db"
import { LOCK, migrate } from "./migrations"
import { UserError, type Actor } from "./users"

/**
 * How people sign in besides a password: today a GitHub App (docs/USERS.md), one per workspace. The app's secrets are
 * encrypted like connection credentials; the rules (who may join, which team gives which role) are plain.
 */

export interface GitHubApp {
  host: string
  appId: string
  clientId: string
  slug?: string
  htmlUrl?: string
  /** The callback the app was created with: a changed BoDash address would break sign-in. */
  callbackUrl?: string
}

export interface GitHubOrg {
  login: string
  installationId?: number
}

export interface TeamRole {
  org: string
  /** The team's slug. */
  team: string
  role: Exclude<Role, "owner">
}

export type JoinMode = "invited" | "members"

export interface GitHubSignIn {
  /** Absent when the app comes from the environment. */
  app?: GitHubApp
  /** Turned off (`bodash sign-in disable github`, or in Settings). */
  disabled?: boolean
  pkce?: boolean
  /** `invited`: only existing and invited people. `members`: any member of an organisation below joins. */
  mode: JoinMode
  /** For someone who joins as a member and is in no mapped team. */
  defaultRole: "viewer" | "editor"
  orgs: GitHubOrg[]
  teams: TeamRole[]
  lastSync?: { at: string; ok: boolean; error?: string }
}

export interface GitHubAppSecrets {
  clientSecret: string
  privateKey: string
}

export const emptyGitHubSignIn = (): GitHubSignIn => ({ mode: "invited", defaultRole: "viewer", orgs: [], teams: [] })

export type SignInRules = Pick<GitHubSignIn, "mode" | "defaultRole" | "teams" | "pkce">

export interface SignInStore {
  github(workspaceId?: string): Promise<{ config: GitHubSignIn; secrets?: GitHubAppSecrets } | null>
  /** The app the manifest flow made. Replacing an app (or its host) takes an owner: it decides who gets in. */
  saveApp(actor: Actor, app: GitHubApp, secrets: GitHubAppSecrets, workspaceId?: string): Promise<void>
  saveRules(actor: Actor, rules: SignInRules, workspaceId?: string): Promise<void>
  /** An organisation the app was installed in (adding again updates the installation). */
  addOrg(actor: Actor, org: GitHubOrg, workspaceId?: string): Promise<void>
  removeOrg(actor: Actor, login: string, workspaceId?: string): Promise<void>
  /** `actor` null: from the command line, the way back in. */
  setDisabled(actor: Actor | null, disabled: boolean, workspaceId?: string): Promise<void>
  recordSync(result: { ok: boolean; error?: string }, workspaceId?: string): Promise<void>
  /** True for the one replica that should check memberships now: nobody has started a check in the last `everyMs`. */
  claimSync(everyMs: number, workspaceId?: string): Promise<boolean>
  remove(actor: Actor, workspaceId?: string): Promise<boolean>
  /** Re-encrypts secrets sealed with an old key; returns how many records. */
  rotate(): Promise<number>
}

const rank = (a: Actor) => (a.role === "break-glass" ? ROLE_RANK.owner : ROLE_RANK[a.role])
const needAdmin = (a: Actor) => {
  if (rank(a) < ROLE_RANK.admin) throw new UserError("Only an admin changes how people sign in.")
}

interface Row {
  config: GitHubSignIn | string
  secret_ct: Buffer | Uint8Array | null
  secret_iv: Buffer | Uint8Array | null
  key_id: string | null
}

const PROVIDER = "github"
const aad = (ws: string) => `signin:${ws}:${PROVIDER}`

export function createSignInStore(db: Db, ring?: Keyring): SignInStore {
  const ready = () => migrate(db)
  const parse = (v: Row["config"]): GitHubSignIn => ({ ...emptyGitHubSignIn(), ...(typeof v === "string" ? (JSON.parse(v) as GitHubSignIn) : v) })

  const read = async (t: Queryable, ws: string, forUpdate = false) =>
    (await t.query<Row>(`select config, secret_ct, secret_iv, key_id from sign_in_providers where workspace_id = $1 and provider = $2${forUpdate ? " for update" : ""}`, [ws, PROVIDER])).rows[0]

  const write = (t: Queryable, ws: string, config: GitHubSignIn, by: string | null) =>
    t.query(
      `insert into sign_in_providers (workspace_id, provider, config, updated_by) values ($1, $2, $3::jsonb, $4)
       on conflict (workspace_id, provider) do update set config = excluded.config, updated_by = coalesce(excluded.updated_by, sign_in_providers.updated_by), updated_at = now()`,
      [ws, PROVIDER, JSON.stringify(config), by],
    )

  /** One writer at a time: two admins saving different parts must not undo each other. */
  const change = async <T>(ws: string, fn: (t: Queryable, config: GitHubSignIn) => Promise<T>): Promise<T> => {
    await ready()
    return db.transaction(async (t) => {
      await t.query("select pg_advisory_xact_lock($1, $2)", [LOCK.app, LOCK.signIn])
      const row = await read(t, ws, true)
      return fn(t, row ? parse(row.config) : emptyGitHubSignIn())
    })
  }

  const needRing = () => {
    if (!ring) throw new UserError("Set BODASH_ENCRYPTION_KEY first: the app's secrets are stored encrypted.", "conflict")
    return ring
  }

  return {
    async github(ws = DEFAULT_WORKSPACE_ID) {
      await ready()
      const row = await read(db, ws)
      if (!row) return null
      const config = parse(row.config)
      if (!row.secret_ct || !row.secret_iv || !row.key_id) return { config }
      const secrets = open(needRing(), aad(ws), { ct: Buffer.from(row.secret_ct), iv: Buffer.from(row.secret_iv), keyId: row.key_id }) as unknown as GitHubAppSecrets
      return { config, secrets }
    },

    async saveApp(actor, app, secrets, ws = DEFAULT_WORKSPACE_ID) {
      needAdmin(actor)
      const key = needRing()
      await change(ws, async (t, config) => {
        const replaces = config.app && (config.app.appId !== app.appId || config.app.host !== app.host)
        if (replaces && rank(actor) < ROLE_RANK.owner) throw new UserError("Only an owner replaces the GitHub App.")
        // Organisations and teams belong to the app and the host they were set up with.
        const next: GitHubSignIn = { ...config, app, disabled: false, ...(replaces && { orgs: [], teams: [], lastSync: undefined }) }
        await write(t, ws, next, actor.id)
        const s = seal(key, aad(ws), { ...secrets })
        await t.query("update sign_in_providers set secret_ct = $3, secret_iv = $4, key_id = $5 where workspace_id = $1 and provider = $2", [ws, PROVIDER, s.ct, s.iv, s.keyId])
      })
    },

    async saveRules(actor, rules, ws = DEFAULT_WORKSPACE_ID) {
      needAdmin(actor)
      if (rules.defaultRole !== "viewer" && rules.defaultRole !== "editor") throw new UserError("People who join by themselves are viewers or editors.", "conflict")
      for (const t of rules.teams) {
        if (!["viewer", "editor", "admin"].includes(t.role)) throw new UserError("A team gives viewer, editor or admin, never owner.", "conflict")
        if (ROLE_RANK[t.role] > rank(actor)) throw new UserError(`You cannot give the ${t.role} role.`)
      }
      await change(ws, async (t, config) => {
        await write(t, ws, { ...config, mode: rules.mode === "members" ? "members" : "invited", defaultRole: rules.defaultRole, teams: rules.teams, pkce: rules.pkce }, actor.id)
      })
    },

    async addOrg(actor, org, ws = DEFAULT_WORKSPACE_ID) {
      needAdmin(actor)
      await change(ws, async (t, config) => {
        const others = config.orgs.filter((o) => o.login.toLowerCase() !== org.login.toLowerCase())
        await write(t, ws, { ...config, orgs: [...others, org] }, actor.id)
      })
    },

    async removeOrg(actor, login, ws = DEFAULT_WORKSPACE_ID) {
      needAdmin(actor)
      await change(ws, async (t, config) => {
        const same = (o: string) => o.toLowerCase() === login.toLowerCase()
        await write(t, ws, { ...config, orgs: config.orgs.filter((o) => !same(o.login)), teams: config.teams.filter((x) => !same(x.org)) }, actor.id)
      })
    },

    async setDisabled(actor, disabled, ws = DEFAULT_WORKSPACE_ID) {
      if (actor) needAdmin(actor)
      await change(ws, async (t, config) => {
        await write(t, ws, { ...config, disabled }, actor?.id ?? null)
      })
    },

    async recordSync(result, ws = DEFAULT_WORKSPACE_ID) {
      await change(ws, async (t, config) => {
        await write(t, ws, { ...config, lastSync: { at: new Date().toISOString(), ...result } }, null)
      })
    },

    async claimSync(everyMs, ws = DEFAULT_WORKSPACE_ID) {
      await ready()
      const rows = await db.query(
        `insert into settings (key, value) values ($1, to_jsonb(now()))
         on conflict (key) do update set value = excluded.value where (settings.value #>> '{}')::timestamptz <= now() - ($2 || ' milliseconds')::interval
         returning 1`,
        [`github-sync:${ws}`, String(everyMs)],
      )
      return rows.rows.length > 0
    },

    async remove(actor, ws = DEFAULT_WORKSPACE_ID) {
      if (rank(actor) < ROLE_RANK.owner) throw new UserError("Only an owner removes the GitHub App.")
      await ready()
      return (await db.query("delete from sign_in_providers where workspace_id = $1 and provider = $2 returning 1", [ws, PROVIDER])).rows.length > 0
    },

    async rotate() {
      const key = needRing()
      await ready()
      return db.transaction(async (t) => {
        const rows = (await t.query<Row & { workspace_id: string }>("select workspace_id, config, secret_ct, secret_iv, key_id from sign_in_providers where secret_ct is not null for update")).rows
        let n = 0
        for (const r of rows) {
          if (!needsRotation(key, { keyId: r.key_id! })) continue
          const s = seal(key, aad(r.workspace_id), open(key, aad(r.workspace_id), { ct: Buffer.from(r.secret_ct!), iv: Buffer.from(r.secret_iv!), keyId: r.key_id! }))
          await t.query("update sign_in_providers set secret_ct = $3, secret_iv = $4, key_id = $5 where workspace_id = $1 and provider = $2", [r.workspace_id, PROVIDER, s.ct, s.iv, s.keyId])
          n++
        }
        return n
      })
    },
  }
}
