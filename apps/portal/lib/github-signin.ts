import { MEMBERSHIP_MAX_AGE_MS, ROLE_RANK, type GitHubPerson } from "@bodash/core/server"
import type { Member, Rules, UserStore } from "@bodash/store-postgres"
import type { GitHubSettings } from "./github"
import { accessOf, joinRole, type Access } from "./github-access"

/**
 * Who a GitHub sign-in is (docs/USERS.md). Membership of an allowed organisation comes first; then the account the
 * identity is linked to, an account with the same confirmed address, an invitation, or — when members may join — a new
 * account. GitHub failing to answer never takes anything away.
 */

export interface Deps {
  users: UserStore
  settings: GitHubSettings
  rules: Rules
}

export interface Person extends GitHubPerson {
  name: string | null
  /** The primary address, only when GitHub has verified it. */
  email?: string
}

export type SignInResult = { ok: true; member: Member; joined?: "new" | "linked"; downgraded?: boolean } | { ok: false; message: string }

const refuse = (message: string): SignInResult => ({ ok: false, message })
const DISABLED = "This account is disabled. Ask an admin."
const orgNames = (s: GitHubSettings) => s.orgs.map((o) => o.login).join(", ")

export const membershipFresh = (verifiedAt: string | null, now = Date.now()) => !!verifiedAt && now - Date.parse(verifiedAt) < MEMBERSHIP_MAX_AGE_MS

/**
 * GitHub says clearly that this person is in none of the allowed organisations. An account that exists because of
 * GitHub (it joined that way, or has no password) is disabled; an invited one only loses its link to GitHub.
 */
export async function dropMembership({ users, settings, rules }: Deps, member: Member): Promise<"disabled" | "unlinked" | "kept"> {
  if (member.disabled) return "kept"
  if (member.joinedVia === "github" || !member.hasPassword) {
    try {
      await users.setDisabled(null, member.id, true, rules)
    } catch (e) {
      // The last owner of an instance without the instance password stays, or nobody could manage it.
      console.warn(`[bodash] ${member.email} left ${orgNames(settings)} but stays enabled: ${(e as Error).message}`)
      return "kept"
    }
    await users.audit.record({ actorId: null, action: "user.disable", target: member.id, data: { reason: "left the GitHub organisation" } })
    return "disabled"
  }
  await users.identities.unlink(settings.provider, member.id)
  await users.audit.record({ actorId: null, action: "identity.unlink", target: member.id, data: { provider: settings.provider, reason: "left the GitHub organisation" } })
  return "unlinked"
}

/** The role GitHub gives, where GitHub manages it and answered completely. */
export async function followTeams({ users, settings, rules }: Deps, member: Member, access: Access): Promise<boolean> {
  if (member.roleSource !== "sso" || access.errors.length || !access.orgs.length) return false
  const { role, ref } = joinRole(settings, access)
  const changed = await users.syncRole(member.id, role, ref, rules)
  if (changed) await users.audit.record({ actorId: null, action: "user.role", target: member.id, data: { ...changed, source: "github", ref } })
  return !!changed
}

/** "Link GitHub" by a signed-in person: any role, since they hold the account already; the organisation rule applies. */
export async function linkToAccount({ users, settings }: Deps, person: Person, member: Member): Promise<{ ok: true } | { ok: false; message: string }> {
  const access = await accessOf(settings, person)
  if (!access.orgs.length) return { ok: false, message: access.errors.length ? "GitHub could not confirm your membership. Try again in a moment." : `@${person.login} is not a member of ${orgNames(settings)}.` }
  const mine = (await users.identities.list(member.id)).find((i) => i.provider === settings.provider)
  if (mine && mine.subject !== String(person.id)) return { ok: false, message: `Your account is linked to @${mine.login}. Unlink it first.` }
  const other = await users.byIdentity(settings.provider, String(person.id))
  if (other && other.id !== member.id) return { ok: false, message: `@${person.login} is already linked to another account.` }
  await users.identities.link(settings.provider, String(person.id), member.id, person.login)
  await users.audit.record({ actorId: member.id, action: "identity.link", target: member.id, data: { provider: settings.provider, login: person.login } })
  return { ok: true }
}

export async function signInWithGitHub(deps: Deps, person: Person, invite?: string): Promise<SignInResult> {
  const { users, settings, rules } = deps
  const subject = String(person.id)
  const access = await accessOf(settings, person)
  const member = await users.byIdentity(settings.provider, subject)

  if (member) {
    if (member.disabled) return refuse(DISABLED)
    if (access.orgs.length) {
      await users.identities.verified(settings.provider, subject, person.login)
      await followTeams(deps, member, access)
    } else if (!access.errors.length) {
      await dropMembership(deps, member)
      return refuse(`@${person.login} is no longer a member of ${orgNames(settings)}.`)
    } else if (!membershipFresh(member.identityVerifiedAt)) {
      return refuse("GitHub could not confirm that you still belong to the organisation. Try again in a while.")
    }
    return { ok: true, member: (await users.get(member.id))! }
  }

  if (!access.orgs.length) {
    return refuse(
      access.errors.length
        ? "GitHub could not confirm that you belong to the organisation. Try again in a moment."
        : `@${person.login} is not a member of ${orgNames(settings)}. Ask an admin for an invitation, or sign in with a password.`,
    )
  }

  const link = async (m: Member, joined: "new" | "linked", downgraded = false): Promise<SignInResult> => {
    await users.identities.link(settings.provider, subject, m.id, person.login)
    await users.audit.record({ actorId: m.id, action: joined === "new" ? "user.join" : "identity.link", target: m.id, data: { provider: settings.provider, login: person.login, role: m.role, ...(downgraded && { downgraded }) } })
    return { ok: true, member: (await users.get(m.id))!, joined, downgraded }
  }
  const name = (person.name?.trim() || person.login).slice(0, 80)
  const join = async (input: Parameters<UserStore["create"]>[0]) => {
    const { member: created, downgraded } = await users.create(input, rules)
    return link(created, "new", downgraded)
  }

  if (invite) {
    const open = await users.invites.peek(invite)
    if (!open || open.kind !== "invite") return refuse("This invitation has expired or was already used. Ask an admin for a new one.")
    const email = open.email ?? person.email
    if (!email) return refuse("Your GitHub account has no verified primary email address.")
    if (await users.byEmail(email)) return refuse(`Someone with the email ${email} already has an account. Sign in, then link GitHub under Account.`)
    const used = await users.invites.consume(invite)
    if (!used) return refuse("This invitation has expired or was already used. Ask an admin for a new one.")
    return join({ email, name, role: used.role ?? "viewer", emailVerified: true, joinedVia: "invite" })
  }

  if (!person.email) return refuse("Your GitHub account has no verified primary email address.")
  const existing = await users.byEmail(person.email)
  if (existing) {
    if (existing.disabled) return refuse(DISABLED)
    // Linking by address alone is only for accounts an admin vouched for, and never for admins: whoever controls the
    // address on GitHub (or an Enterprise Server) would get the account.
    const trusted = existing.emailVerified && ROLE_RANK[existing.role] <= ROLE_RANK.editor
    const taken = (await users.identities.list(existing.id)).some((i) => i.provider === settings.provider)
    if (!trusted || taken) return refuse(`An account with ${person.email} exists. Sign in with your password, then link GitHub under Account.`)
    return link(existing, "linked")
  }

  const invited = await users.invites.consumeFor(person.email)
  if (invited) return join({ email: person.email, name, role: invited.role ?? "viewer", emailVerified: true, joinedVia: "invite" })

  if (settings.mode !== "members") return refuse("There is no account for you here yet. Ask an admin for an invitation.")
  const { role, ref } = joinRole(settings, access)
  return join({ email: person.email, name, role, emailVerified: true, joinedVia: "github", roleSource: "sso", roleSourceRef: ref })
}
