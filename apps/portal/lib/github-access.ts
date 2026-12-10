import { ROLE_RANK, type GitHubPerson } from "@bodash/core/server"
import type { TeamRole } from "@bodash/store-postgres"
import { githubClient, installationToken, type GitHubSettings } from "./github"

/** What GitHub says about one person right now. "Not a member" and "could not ask" are never the same answer. */
export interface Access {
  /** Allowed organisations the person is an active member of. */
  orgs: string[]
  /** Organisations (or teams) GitHub did not answer for; with any, nothing may be taken away. */
  errors: string[]
  /** The highest role their mapped teams give. */
  team?: { role: TeamRole["role"]; ref: string }
}

export async function accessOf(s: GitHubSettings, person: GitHubPerson): Promise<Access> {
  const out: Access = { orgs: [], errors: [] }
  const api = githubClient(s.host)
  for (const org of s.orgs) {
    try {
      const token = await installationToken(s, org)
      if (!(await api.isOrgMember(token, org.login, person))) continue
      out.orgs.push(org.login)
      for (const t of s.teams.filter((x) => x.org.toLowerCase() === org.login.toLowerCase())) {
        if (out.team && ROLE_RANK[out.team.role] >= ROLE_RANK[t.role]) continue
        if (await api.isTeamMember(token, org.login, t.team, person.login)) out.team = { role: t.role, ref: `${org.login}/${t.team}` }
      }
    } catch (e) {
      out.errors.push(`${org.login}: ${(e as Error).message}`)
    }
  }
  return out
}

/** The role someone joins with: their teams', else the default. */
export const joinRole = (s: GitHubSettings, a: Access): { role: TeamRole["role"]; ref: string } => a.team ?? { role: s.defaultRole, ref: a.orgs[0] ?? "" }
