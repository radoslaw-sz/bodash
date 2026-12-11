import { BREAK_GLASS_ID, canAssignRole, countsAsSeat, DEFAULT_WORKSPACE_ID, generateInvite, hashToken, INVITE_TTL_MS, isRole, nameProblem, ROLE_RANK, type Role } from "@bodash/core/server"
import type { Db, Queryable } from "./db"
import { NOTIFY_CHANNEL } from "./connections"
import { LOCK, migrate } from "./migrations"

/**
 * Accounts (docs/USERS.md): users, their role in the workspace (a membership), the identities they sign in with
 * elsewhere (GitHub, OIDC), invitations / password-reset links and the audit log. All in the database, so a role
 * changed on one replica applies on every one — each write sends `pg_notify('bodash', 'user:<id>')`.
 *
 * Rules that are about money or safety live here, in one place: who may give which role (`canAssignRole`), seats
 * (`maxEditors`), and that an instance without the instance password always has an owner.
 */

export type RoleSource = "manual" | "sso"
export type JoinedVia = "invite" | "github" | "oidc" | "cli"

/** Who acts: a signed-in member, or the instance password (`break-glass`, ranks as owner). */
export interface Actor {
  id: string
  role: Role | "break-glass"
}
export const breakGlassActor = (): Actor => ({ id: BREAK_GLASS_ID, role: "break-glass" })

export interface Member {
  id: string
  email: string
  emailVerified: boolean
  name: string
  hasPassword: boolean
  disabled: boolean
  sessionVersion: number
  createdAt: string
  workspaceId: string
  role: Role
  roleSource: RoleSource
  roleSourceRef: string | null
  joinedVia: JoinedVia
  lastSeenAt: string | null
  /** When a linked identity (GitHub) was last confirmed; null without one. */
  identityVerifiedAt: string | null
}

export interface Invite {
  id: string
  kind: "invite" | "reset"
  role: Role | null
  email: string | null
  userId: string | null
  createdBy: string
  createdAt: string
  expiresAt: string
  usedAt: string | null
}

export interface Identity {
  provider: string
  subject: string
  userId: string
  login: string | null
  lastVerifiedAt: string | null
}

export interface AuditEvent {
  id: string
  workspaceId: string | null
  actorId: string | null
  action: string
  target: string | null
  data: unknown
  at: string
}

/** A change was refused; `message` says why in words for the person who asked. */
export class UserError extends Error {
  /** By name: a bundler may hold two copies of this class (the store is made in one chunk, the refusal read in another). */
  static [Symbol.hasInstance](value: unknown) {
    return value instanceof Error && value.name === "UserError"
  }

  constructor(
    message: string,
    readonly code: "forbidden" | "not-found" | "conflict" | "no-seat" | "last-owner" = "forbidden",
  ) {
    super(message)
    this.name = "UserError"
  }
}

/** What the caller knows about the instance, for the rules that depend on it. */
export interface Rules {
  /** Seats for editors and above (`Entitlements.maxEditors`); default unlimited. */
  maxEditors?: number
  /** The instance password cannot sign in (`BODASH_BREAK_GLASS=off`): then the last active owner must stay. */
  requireOwner?: boolean
}

interface MemberRow {
  id: string
  email: string
  email_verified_at: Date | string | null
  name: string
  password_hash: string | null
  session_version: number
  created_at: Date | string
  disabled_at: Date | string | null
  workspace_id: string
  role: string
  role_source: string
  role_source_ref: string | null
  joined_via: string
  last_seen_at: Date | string | null
  identity_verified_at: Date | string | null
}

const iso = (v: Date | string | null) => (v == null ? null : new Date(v).toISOString())
const MEMBER_SELECT = `select u.id, u.email, u.email_verified_at, u.name, u.password_hash, u.session_version, u.created_at, u.disabled_at,
  m.workspace_id, m.role, m.role_source, m.role_source_ref, m.joined_via, m.last_seen_at,
  (select max(x.last_verified_at) from user_identities x where x.user_id = u.id) as identity_verified_at
  from users u join memberships m on m.user_id = u.id`
const toMember = (r: MemberRow): Member => ({
  id: r.id,
  email: r.email,
  emailVerified: r.email_verified_at != null,
  name: r.name,
  hasPassword: r.password_hash != null,
  disabled: r.disabled_at != null,
  sessionVersion: Number(r.session_version),
  createdAt: iso(r.created_at)!,
  workspaceId: r.workspace_id,
  role: (isRole(r.role) ? r.role : "viewer") as Role,
  roleSource: r.role_source === "sso" ? "sso" : "manual",
  roleSourceRef: r.role_source_ref,
  joinedVia: (["invite", "github", "oidc", "cli"].includes(r.joined_via) ? r.joined_via : "invite") as JoinedVia,
  lastSeenAt: iso(r.last_seen_at),
  identityVerifiedAt: iso(r.identity_verified_at),
})

interface InviteRow {
  id: string
  kind: string
  role: string | null
  email: string | null
  user_id: string | null
  created_by: string
  created_at: Date | string
  expires_at: Date | string
  used_at: Date | string | null
}
const toInvite = (r: InviteRow): Invite => ({
  id: r.id,
  kind: r.kind === "reset" ? "reset" : "invite",
  role: isRole(r.role) ? r.role : null,
  email: r.email,
  userId: r.user_id,
  createdBy: r.created_by,
  createdAt: iso(r.created_at)!,
  expiresAt: iso(r.expires_at)!,
  usedAt: iso(r.used_at),
})
const INVITE_SELECT = "select id, kind, role, email, user_id, created_by, created_at, expires_at, used_at from invites"

/** `last_seen_at` is only rewritten when it is older than this: a write on every request would be a write per MCP call. */
export const SEEN_EVERY_MS = 60 * 60_000

export interface NewMember {
  email: string
  name: string
  passwordHash?: string | null
  role: Role
  /** The provider (or the admin who typed the address into an invitation) vouches for the address. */
  emailVerified?: boolean
  joinedVia?: JoinedVia
  roleSource?: RoleSource
  roleSourceRef?: string | null
}

export interface UserStore {
  list(workspaceId?: string): Promise<Member[]>
  get(id: string, workspaceId?: string): Promise<Member | null>
  byEmail(email: string, workspaceId?: string): Promise<Member | null>
  byIdentity(provider: string, subject: string, workspaceId?: string): Promise<Member | null>
  /** Active seats: editors and above, not disabled. */
  seatsUsed(workspaceId?: string): Promise<number>
  /**
   * Adds a person. When the role takes a seat and none is left they join as a viewer (`downgraded`): signing in
   * must never fail because of a limit.
   */
  create(input: NewMember, rules?: Rules, workspaceId?: string): Promise<{ member: Member; downgraded: boolean }>
  setRole(actor: Actor, userId: string, role: Role, rules?: Rules, source?: { source: RoleSource; ref?: string | null }): Promise<Member>
  setName(userId: string, name: string): Promise<void>
  /**
   * The role the sign-in provider says. Only where the provider manages it (`role_source = sso`), never for or to an
   * owner; with no seat left the person keeps the role they have. Null when nothing changed.
   */
  syncRole(userId: string, role: Exclude<Role, "owner">, ref: string, rules?: Rules): Promise<{ from: Role; to: Role } | null>
  /** Hands a role an admin had set by hand back to the sign-in provider. */
  followProvider(actor: Actor, userId: string): Promise<Member>
  /** The stored password hash (never part of `Member`); null when the person has none (they sign in elsewhere). */
  passwordHashOf(userId: string): Promise<string | null>
  /** Sets the password and ends every session of that person; returns the new `sessionVersion` (for a fresh cookie). */
  setPassword(userId: string, passwordHash: string): Promise<number>
  /** Ends every session of that person; returns the new `sessionVersion`. API tokens are not touched. */
  endSessions(userId: string): Promise<number>
  /** Replaces a hash with a stronger one of the same password (`passwordNeedsRehash`): sessions stay. */
  setPasswordKeepingSessions(userId: string, passwordHash: string): Promise<void>
  verifyEmail(userId: string): Promise<void>
  /** Disabling ends the sessions too (and their API tokens stop working). */
  setDisabled(actor: Actor | null, userId: string, disabled: boolean, rules?: Rules): Promise<Member>
  /** Marks the person as seen, at most once per `SEEN_EVERY_MS`. */
  touch(userId: string, workspaceId?: string): Promise<void>

  identities: {
    link(provider: string, subject: string, userId: string, login?: string | null): Promise<void>
    list(userId: string): Promise<Identity[]>
    /** Up to date login, and the time membership of the provider's org was last confirmed. */
    verified(provider: string, subject: string, login?: string | null): Promise<void>
    unlink(provider: string, userId: string): Promise<boolean>
    /** Everyone linked to a provider (for its background check). */
    ofProvider(provider: string): Promise<Identity[]>
  }

  invites: {
    /** `secret` is shown once. An invitation needs a role the creator may give; a reset needs the person. */
    create(
      actor: Actor,
      input: { kind?: "invite" | "reset"; role?: Role; email?: string; userId?: string },
      workspaceId?: string,
    ): Promise<{ invite: Invite; secret: string }>
    list(workspaceId?: string): Promise<Invite[]>
    /** The open (unused, unexpired) invitation behind a secret, without using it. */
    peek(secret: string): Promise<Invite | null>
    /** Uses it, once: null when unknown, used or expired. */
    consume(secret: string): Promise<Invite | null>
    /** Uses the newest open invitation made for this address (a provider vouched that the person holds it). */
    consumeFor(email: string, workspaceId?: string): Promise<Invite | null>
    revoke(id: string): Promise<boolean>
  }

  audit: {
    record(event: { actorId?: string | null; action: string; target?: string | null; data?: unknown; workspaceId?: string | null }): Promise<void>
    list(opts?: { limit?: number; before?: string }): Promise<AuditEvent[]>
    /** Deletes events older than `days`; returns how many. */
    prune(days: number): Promise<number>
  }
}

const json = (v: unknown) => JSON.stringify(v ?? null)

export function createUserStore(db: Db): UserStore {
  const ready = () => migrate(db)
  const q = async <T>(sql: string, params?: unknown[]): Promise<T[]> => {
    await ready()
    return (await db.query<T>(sql, params)).rows
  }
  const notify = (t: Queryable, id: string) => t.query("select pg_notify($1, $2)", [NOTIFY_CHANNEL, `user:${id}`])
  const one = async (sql: string, params: unknown[]) => {
    const [row] = await q<MemberRow>(sql, params)
    return row ? toMember(row) : null
  }
  const getIn = async (t: Queryable, id: string, ws: string) => {
    const [row] = (await t.query<MemberRow>(`${MEMBER_SELECT} where u.id = $1 and m.workspace_id = $2`, [id, ws])).rows
    return row ? toMember(row) : null
  }
  const seatsIn = async (t: Queryable, ws: string) =>
    Number((await t.query<{ n: string }>("select count(*) as n from memberships m join users u on u.id = m.user_id where m.workspace_id = $1 and u.disabled_at is null and m.role in ('editor', 'admin', 'owner')", [ws])).rows[0]!.n)
  const ownersIn = async (t: Queryable, ws: string) =>
    Number((await t.query<{ n: string }>("select count(*) as n from memberships m join users u on u.id = m.user_id where m.workspace_id = $1 and u.disabled_at is null and m.role = 'owner'", [ws])).rows[0]!.n)
  /** Role changes, new members and disabling run in one transaction under one lock, so two admins cannot both take the last seat or both demote the last owner. */
  const locked = <T>(fn: (t: Queryable) => Promise<T>) =>
    ready().then(() =>
      db.transaction(async (t) => {
        await t.query("select pg_advisory_xact_lock($1, $2)", [LOCK.app, LOCK.users])
        return fn(t)
      }),
    )

  return {
    list: (ws = DEFAULT_WORKSPACE_ID) => q<MemberRow>(`${MEMBER_SELECT} where m.workspace_id = $1 order by u.created_at, u.id`, [ws]).then((r) => r.map(toMember)),
    get: (id, ws = DEFAULT_WORKSPACE_ID) => one(`${MEMBER_SELECT} where u.id = $1 and m.workspace_id = $2`, [id, ws]),
    byEmail: (email, ws = DEFAULT_WORKSPACE_ID) => one(`${MEMBER_SELECT} where lower(u.email) = lower($1) and m.workspace_id = $2`, [email.trim(), ws]),
    byIdentity: (provider, subject, ws = DEFAULT_WORKSPACE_ID) =>
      one(`${MEMBER_SELECT} join user_identities i on i.user_id = u.id where i.provider = $1 and i.subject = $2 and m.workspace_id = $3`, [provider, subject, ws]),
    async seatsUsed(ws = DEFAULT_WORKSPACE_ID) {
      await ready()
      return seatsIn(db, ws)
    },

    async create(input, rules = {}, ws = DEFAULT_WORKSPACE_ID) {
      const email = input.email.trim()
      if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new UserError("That does not look like an email address.", "conflict")
      // Without a name the address stands in for it, however long.
      const problem = input.name.trim() ? nameProblem(input.name) : undefined
      if (problem) throw new UserError(problem, "conflict")
      const name = input.name.trim() || email
      return locked(async (t) => {
        if ((await t.query("select 1 from users where lower(email) = lower($1)", [email])).rows.length) throw new UserError("Someone with this email already has an account.", "conflict")
        const downgraded = countsAsSeat(input.role) && (await seatsIn(t, ws)) >= (rules.maxEditors ?? Number.POSITIVE_INFINITY)
        const role: Role = downgraded ? "viewer" : input.role
        const [u] = (
          await t.query<{ id: string }>("insert into users (email, email_verified_at, name, password_hash) values ($1, $2, $3, $4) returning id", [email, input.emailVerified ? new Date().toISOString() : null, name, input.passwordHash ?? null])
        ).rows
        await t.query("insert into memberships (workspace_id, user_id, role, role_source, role_source_ref, joined_via) values ($1, $2, $3, $4, $5, $6)", [
          ws,
          u!.id,
          role,
          input.roleSource ?? "manual",
          input.roleSourceRef ?? null,
          input.joinedVia ?? "invite",
        ])
        await notify(t, u!.id)
        return { member: (await getIn(t, u!.id, ws))!, downgraded }
      })
    },

    async setRole(actor, userId, role, rules = {}, source = { source: "manual" }) {
      const ws = DEFAULT_WORKSPACE_ID
      return locked(async (t) => {
        const target = await getIn(t, userId, ws)
        if (!target) throw new UserError("No such member.", "not-found")
        const decision = canAssignRole(actor.role, target.role, role)
        if (!decision.ok) throw new UserError(decision.reason)
        if (target.role === role && target.roleSource === source.source && target.roleSourceRef === (source.ref ?? null)) return target
        if (countsAsSeat(role) && !countsAsSeat(target.role) && !target.disabled && (await seatsIn(t, ws)) >= (rules.maxEditors ?? Number.POSITIVE_INFINITY))
          throw new UserError("No editor seat is left. Free one or raise the limit first.", "no-seat")
        if (rules.requireOwner && target.role === "owner" && role !== "owner" && !target.disabled && (await ownersIn(t, ws)) <= 1)
          throw new UserError("This is the last owner. Make someone else an owner first.", "last-owner")
        await t.query("update memberships set role = $3, role_source = $4, role_source_ref = $5 where workspace_id = $1 and user_id = $2", [ws, userId, role, source.source, source.ref ?? null])
        await notify(t, userId)
        return (await getIn(t, userId, ws))!
      })
    },

    async setName(userId, name) {
      const problem = nameProblem(name)
      if (problem) throw new UserError(problem, "conflict")
      await q("update users set name = $2 where id = $1", [userId, name.trim()])
      await db.query("select pg_notify($1, $2)", [NOTIFY_CHANNEL, `user:${userId}`])
    },
    async syncRole(userId, role, ref, rules = {}) {
      const ws = DEFAULT_WORKSPACE_ID
      return locked(async (t) => {
        const target = await getIn(t, userId, ws)
        if (!target || target.disabled || target.roleSource !== "sso" || target.role === "owner") return null
        if (countsAsSeat(role) && !countsAsSeat(target.role) && (await seatsIn(t, ws)) >= (rules.maxEditors ?? Number.POSITIVE_INFINITY)) return null
        if (target.role === role && target.roleSourceRef === ref) return null
        await t.query("update memberships set role = $3, role_source_ref = $4 where workspace_id = $1 and user_id = $2", [ws, userId, role, ref])
        if (target.role === role) return null
        await notify(t, userId)
        return { from: target.role, to: role }
      })
    },
    async followProvider(actor, userId) {
      const ws = DEFAULT_WORKSPACE_ID
      return locked(async (t) => {
        const target = await getIn(t, userId, ws)
        if (!target) throw new UserError("No such member.", "not-found")
        if (target.role === "owner") throw new UserError("An owner's role is never managed by a sign-in provider.", "conflict")
        const decision = canAssignRole(actor.role, target.role, target.role)
        if (!decision.ok) throw new UserError(decision.reason)
        await t.query("update memberships set role_source = 'sso', role_source_ref = null where workspace_id = $1 and user_id = $2", [ws, userId])
        await notify(t, userId)
        return (await getIn(t, userId, ws))!
      })
    },
    async passwordHashOf(userId) {
      return (await q<{ password_hash: string | null }>("select password_hash from users where id = $1", [userId]))[0]?.password_hash ?? null
    },
    async setPasswordKeepingSessions(userId, passwordHash) {
      await q("update users set password_hash = $2 where id = $1", [userId, passwordHash])
    },
    async setPassword(userId, passwordHash) {
      const [row] = await q<{ session_version: number }>("update users set password_hash = $2, session_version = session_version + 1 where id = $1 returning session_version", [userId, passwordHash])
      if (!row) throw new UserError("No such member.", "not-found")
      await db.query("select pg_notify($1, $2)", [NOTIFY_CHANNEL, `user:${userId}`])
      return Number(row.session_version)
    },
    async endSessions(userId) {
      const [row] = await q<{ session_version: number }>("update users set session_version = session_version + 1 where id = $1 returning session_version", [userId])
      if (!row) throw new UserError("No such member.", "not-found")
      await db.query("select pg_notify($1, $2)", [NOTIFY_CHANNEL, `user:${userId}`])
      return Number(row.session_version)
    },
    async verifyEmail(userId) {
      await q("update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1", [userId])
    },

    async setDisabled(actor, userId, disabled, rules = {}) {
      const ws = DEFAULT_WORKSPACE_ID
      return locked(async (t) => {
        const target = await getIn(t, userId, ws)
        if (!target) throw new UserError("No such member.", "not-found")
        // `actor` null = the system (a revoked GitHub membership), which may disable anyone.
        if (actor) {
          const rank = actor.role === "break-glass" ? ROLE_RANK.owner : ROLE_RANK[actor.role]
          if (actor.id === userId) throw new UserError("You cannot disable your own account.")
          if (rank < ROLE_RANK.owner && ROLE_RANK[target.role] >= rank) throw new UserError(`You cannot disable someone who is ${target.role}.`)
        }
        if (disabled === target.disabled) return target
        if (disabled && rules.requireOwner && target.role === "owner" && (await ownersIn(t, ws)) <= 1) throw new UserError("This is the last owner. Make someone else an owner first.", "last-owner")
        if (!disabled && countsAsSeat(target.role) && (await seatsIn(t, ws)) >= (rules.maxEditors ?? Number.POSITIVE_INFINITY))
          throw new UserError("No editor seat is left to enable this account.", "no-seat")
        await t.query("update users set disabled_at = $2, session_version = session_version + 1 where id = $1", [userId, disabled ? new Date().toISOString() : null])
        await notify(t, userId)
        return (await getIn(t, userId, ws))!
      })
    },

    async touch(userId, ws = DEFAULT_WORKSPACE_ID) {
      await q("update memberships set last_seen_at = now() where workspace_id = $1 and user_id = $2 and (last_seen_at is null or last_seen_at < now() - ($3 || ' milliseconds')::interval)", [ws, userId, String(SEEN_EVERY_MS)])
    },

    identities: {
      async link(provider, subject, userId, login) {
        await q(
          `insert into user_identities (provider, subject, user_id, login, last_verified_at) values ($1, $2, $3, $4, now())
           on conflict (provider, subject) do update set login = excluded.login, last_verified_at = now() where user_identities.user_id = excluded.user_id`,
          [provider, subject, userId, login ?? null],
        )
        if (!(await q("select 1 from user_identities where provider = $1 and subject = $2 and user_id = $3", [provider, subject, userId])).length) throw new UserError("That account is already linked to someone else.", "conflict")
      },
      list: async (userId) =>
        (await q<{ provider: string; subject: string; user_id: string; login: string | null; last_verified_at: Date | string | null }>("select provider, subject, user_id, login, last_verified_at from user_identities where user_id = $1 order by provider", [userId])).map((r) => ({
          provider: r.provider,
          subject: r.subject,
          userId: r.user_id,
          login: r.login,
          lastVerifiedAt: iso(r.last_verified_at),
        })),
      async verified(provider, subject, login) {
        await q("update user_identities set last_verified_at = now(), login = coalesce($3, login) where provider = $1 and subject = $2", [provider, subject, login ?? null])
      },
      async unlink(provider, userId) {
        return (await q("delete from user_identities where provider = $1 and user_id = $2 returning 1", [provider, userId])).length > 0
      },
      ofProvider: async (provider) =>
        (await q<{ subject: string; user_id: string; login: string | null; last_verified_at: Date | string | null }>("select subject, user_id, login, last_verified_at from user_identities where provider = $1 order by subject", [provider])).map((r) => ({
          provider,
          subject: r.subject,
          userId: r.user_id,
          login: r.login,
          lastVerifiedAt: iso(r.last_verified_at),
        })),
    },

    invites: {
      async create(actor, input, ws = DEFAULT_WORKSPACE_ID) {
        const kind = input.kind ?? "invite"
        let role: Role | null = null
        let email = input.email?.trim() || null
        if (kind === "invite") {
          role = input.role ?? "viewer"
          const decision = canAssignRole(actor.role, undefined, role)
          if (!decision.ok) throw new UserError(decision.reason)
          if (email && !/^[^\s@]+@[^\s@]+$/.test(email)) throw new UserError("That does not look like an email address.", "conflict")
          // Such a link could never be used: the account is already there.
          if (email && (await q("select 1 from users where lower(email) = lower($1)", [email])).length) throw new UserError("Someone with this email already has an account. Change their role instead of inviting them.", "conflict")
        } else {
          if (!input.userId) throw new UserError("A reset needs the person.", "conflict")
          const target = await (async () => {
            const [row] = await q<MemberRow>(`${MEMBER_SELECT} where u.id = $1 and m.workspace_id = $2`, [input.userId, ws])
            return row ? toMember(row) : null
          })()
          if (!target) throw new UserError("No such member.", "not-found")
          const rank = actor.role === "break-glass" ? ROLE_RANK.owner : ROLE_RANK[actor.role]
          if (rank < ROLE_RANK.owner && ROLE_RANK[target.role] >= rank && actor.id !== target.id) throw new UserError(`You cannot reset the password of someone who is ${target.role}.`)
          email = target.email
        }
        const secret = generateInvite()
        const [row] = await q<InviteRow>(
          `insert into invites (workspace_id, hash, kind, role, email, user_id, created_by, expires_at) values ($1, $2, $3, $4, $5, $6, $7, $8)
           returning id, kind, role, email, user_id, created_by, created_at, expires_at, used_at`,
          [ws, hashToken(secret), kind, role, email, kind === "reset" ? input.userId : null, actor.id, new Date(Date.now() + INVITE_TTL_MS).toISOString()],
        )
        return { invite: toInvite(row!), secret }
      },
      list: async (ws = DEFAULT_WORKSPACE_ID) => (await q<InviteRow>(`${INVITE_SELECT} where workspace_id = $1 and used_at is null and expires_at > now() order by created_at desc`, [ws])).map(toInvite),
      async peek(secret) {
        const [row] = await q<InviteRow>(`${INVITE_SELECT} where hash = $1 and used_at is null and expires_at > now()`, [hashToken(secret)])
        return row ? toInvite(row) : null
      },
      async consume(secret) {
        const [row] = await q<InviteRow>("update invites set used_at = now() where hash = $1 and used_at is null and expires_at > now() returning id, kind, role, email, user_id, created_by, created_at, expires_at, used_at", [hashToken(secret)])
        return row ? toInvite(row) : null
      },
      async consumeFor(email, ws = DEFAULT_WORKSPACE_ID) {
        const [row] = await q<InviteRow>(
          `update invites set used_at = now() where used_at is null and id = (
             select id from invites where workspace_id = $1 and kind = 'invite' and used_at is null and expires_at > now() and lower(email) = lower($2) order by created_at desc limit 1
           ) returning id, kind, role, email, user_id, created_by, created_at, expires_at, used_at`,
          [ws, email.trim()],
        )
        return row ? toInvite(row) : null
      },
      async revoke(id) {
        return (await q("delete from invites where id = $1 and used_at is null returning 1", [id])).length > 0
      },
    },

    audit: {
      async record(e) {
        await q("insert into audit_events (workspace_id, actor_id, action, target, data) values ($1, $2, $3, $4, $5::jsonb)", [e.workspaceId === undefined ? DEFAULT_WORKSPACE_ID : e.workspaceId, e.actorId ?? null, e.action, e.target ?? null, json(e.data)])
      },
      async list(opts = {}) {
        const rows = await q<{ id: string; workspace_id: string | null; actor_id: string | null; action: string; target: string | null; data: unknown; at: Date | string }>(
          "select id, workspace_id, actor_id, action, target, data, at from audit_events where ($2::bigint is null or id < $2::bigint) order by id desc limit $1",
          [Math.min(opts.limit ?? 100, 500), opts.before ?? null],
        )
        return rows.map((r) => ({ id: String(r.id), workspaceId: r.workspace_id, actorId: r.actor_id, action: r.action, target: r.target, data: r.data, at: iso(r.at)! }))
      },
      async prune(days) {
        const rows = await q("delete from audit_events where at < now() - ($1 || ' days')::interval returning 1", [String(days)])
        return rows.length
      },
    },
  }
}
