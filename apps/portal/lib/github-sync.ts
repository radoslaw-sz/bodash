import { DEFAULT_WORKSPACE_ID, getEntitlements, ROLE_RANK, type GitHubPerson } from "@bodash/core/server"
import type { UserStore } from "@bodash/store-postgres"
import { clearMemberCache, getBreakGlassMode, getUserStore } from "./auth"
import { getSignInStore, githubClient, githubSettings, installationToken } from "./github"
import { accessOf, type Access } from "./github-access"
import { dropMembership, followTeams, type Deps } from "./github-signin"

/**
 * Every six hours: who of the linked accounts is still in an allowed organisation, and which teams they are in
 * (docs/USERS.md). Lists are read once per run, not once per person. GitHub failing to answer takes nothing away.
 */

export const SYNC_EVERY_MS = 6 * 3600 * 1000

export interface SyncReport {
  checked: number
  roles: number
  disabled: number
  unlinked: number
  errors: string[]
}

interface Roster {
  org: string
  members: Map<number, GitHubPerson>
  teams: { team: string; role: "viewer" | "editor" | "admin"; ids: Set<number> }[]
}

export async function syncWith(deps: Deps): Promise<SyncReport> {
  const { users, settings } = deps
  const api = githubClient(settings.host)
  const report: SyncReport = { checked: 0, roles: 0, disabled: 0, unlinked: 0, errors: [] }
  const rosters: Roster[] = []
  for (const org of settings.orgs) {
    try {
      const token = await installationToken(settings, org)
      const members = await api.orgMembers(token, org.login)
      // An organisation has at least an owner: an empty list means we were not allowed to see.
      if (!members.length) throw new Error("no members were listed")
      const teams: Roster["teams"] = []
      for (const t of settings.teams.filter((x) => x.org.toLowerCase() === org.login.toLowerCase())) {
        teams.push({ team: t.team, role: t.role, ids: new Set((await api.teamMembers(token, org.login, t.team)).map((p) => p.id)) })
      }
      rosters.push({ org: org.login, members: new Map(members.map((p) => [p.id, p])), teams })
    } catch (e) {
      report.errors.push(`${org.login}: ${(e as Error).message}`)
    }
  }
  const complete = !report.errors.length

  for (const identity of await users.identities.ofProvider(settings.provider)) {
    const member = await users.get(identity.userId)
    if (!member || member.disabled) continue
    report.checked++
    const id = Number(identity.subject)
    const inOrgs = rosters.filter((r) => r.members.has(id))
    if (inOrgs.length) {
      await users.identities.verified(settings.provider, identity.subject, inOrgs[0]!.members.get(id)!.login)
      let team: Access["team"]
      for (const r of inOrgs) for (const t of r.teams) if (t.ids.has(id) && (!team || ROLE_RANK[t.role] > ROLE_RANK[team.role])) team = { role: t.role, ref: `${r.org}/${t.team}` }
      if (await followTeams(deps, member, { orgs: inOrgs.map((r) => r.org), errors: report.errors, ...(team && { team }) })) report.roles++
    } else if (complete && identity.login) {
      // Asked once more about this very person before anything is taken away: a list can be short for other reasons
      // (without the permission GitHub lists public members only, and says "not allowed" when asked about one).
      const confirmed = await accessOf(settings, { id, login: identity.login })
      if (confirmed.orgs.length || confirmed.errors.length) {
        report.errors.push(...confirmed.errors)
        continue
      }
      const outcome = await dropMembership(deps, member)
      if (outcome === "disabled") report.disabled++
      if (outcome === "unlinked") report.unlinked++
    } else continue
    clearMemberCache(member.id)
  }
  return report
}

/** One run with the settings in force; null when there is nothing to check. */
export async function syncGitHub(): Promise<SyncReport | null> {
  const users: UserStore | undefined = getUserStore()
  const store = getSignInStore()
  const settings = await githubSettings()
  if (!users || !store || !settings || settings.disabled || !settings.orgs.length) return null
  const rules = { maxEditors: getEntitlements(DEFAULT_WORKSPACE_ID).maxEditors, requireOwner: getBreakGlassMode() === "off" }
  const report = await syncWith({ users, settings, rules })
  const error = report.errors.join("; ") || undefined
  // One line in the audit log when checking starts to fail, not one every six hours.
  if (error && settings.lastSync?.ok !== false) await users.audit.record({ actorId: null, action: "signin.github.sync-failed", target: "github", data: { error } })
  await store.recordSync({ ok: !error, ...(error && { error }) })
  return report
}

const g = globalThis as { __bodashGitHubSync?: boolean }

/** Started once per process; the database decides which replica actually checks. */
export function startMembershipChecks() {
  if (g.__bodashGitHubSync) return
  g.__bodashGitHubSync = true
  const run = async () => {
    try {
      if (await getSignInStore()?.claimSync(SYNC_EVERY_MS)) {
        const r = await syncGitHub()
        if (r?.errors.length) console.warn(`[bodash] GitHub membership check incomplete: ${r.errors.join("; ")}`)
      }
    } catch (e) {
      console.warn(`[bodash] GitHub membership check failed: ${(e as Error).message}`)
    }
  }
  setTimeout(run, 60_000).unref()
  setInterval(run, 15 * 60_000).unref()
}
