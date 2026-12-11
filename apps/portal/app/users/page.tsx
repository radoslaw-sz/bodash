import { Badge } from "@bodash/ui/components/badge"
import { Button } from "@bodash/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { canAssignRole, DEFAULT_WORKSPACE_ID, getEntitlements, ROLES } from "@bodash/core/server"
import { InviteForm } from "@/components/invite-form"
import { MemberRow } from "@/components/member-controls"
import { PageHeader } from "@/components/page-header"
import { currentActor } from "@/lib/actor"
import { getBreakGlassMode, getUserStore } from "@/lib/auth"
import { githubSettings } from "@/lib/github"
import { revokeInvite } from "./actions"

export const metadata = { title: "Users" }
export const dynamic = "force-dynamic"

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "never")

export default async function UsersPage() {
  const users = getUserStore()
  const actor = await currentActor()
  if (!users || !actor) {
    return (
      <>
        <PageHeader title="Users" description="Accounts and roles." />
        <p className="p-6 text-sm text-muted-foreground">Accounts are stored in Postgres: set <code>BODASH_DATABASE_URL</code>. Without it BoDash has only the instance password.</p>
      </>
    )
  }
  const [members, invites, seats] = await Promise.all([users.list(), users.invites.list(), users.seatsUsed()])
  const max = getEntitlements(DEFAULT_WORKSPACE_ID).maxEditors
  const github = await githubSettings().catch(() => null)
  const logins = new Map((github ? await users.identities.ofProvider(github.provider) : []).map((i) => [i.userId, i.login ?? i.subject]))
  const actorRole = actor.role === "break-glass" ? ("break-glass" as const) : actor.role
  const giveable = (target?: (typeof members)[number]) => ROLES.filter((r) => canAssignRole(actorRole, target?.role, r).ok)
  const mode = getBreakGlassMode()
  return (
    <>
      <PageHeader title="Users" description="Who can sign in, and what they may do." />
      <div className="max-w-3xl space-y-4 p-6 text-sm">
        <Card>
          <CardHeader>
            <CardTitle>Invite</CardTitle>
            <CardDescription>
              viewer reads · editor changes views · admin manages people and connections · owner can make owners
              {Number.isFinite(max) && ` · ${seats} of ${max} seats used`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <InviteForm roles={giveable()} />
            {!!invites.length && (
              <div className="mt-4 divide-y border-t">
                {invites.map((i) => (
                  <form key={i.id} action={revokeInvite} className="flex items-center gap-3 py-2">
                    <input type="hidden" name="id" value={i.id} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate">{i.kind === "reset" ? `Password reset for ${i.email}` : (i.email ?? "Anyone with the link")}</p>
                      <p className="text-xs text-muted-foreground">{i.role ? `${i.role} · ` : ""}expires {when(i.expiresAt)}</p>
                    </div>
                    <Button size="sm" variant="ghost">Revoke</Button>
                  </form>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>People</CardTitle>
            {mode === "form" && <CardDescription>The instance password still signs in as owner (BODASH_BREAK_GLASS).</CardDescription>}
          </CardHeader>
          <CardContent>
            {!members.length && <p className="text-muted-foreground">No accounts yet. Invite yourself first, as <b>owner</b>.</p>}
            <div className="divide-y">
              {members.map((m) => {
                const options = giveable(m)
                const canManage = options.length > 0 && m.id !== actor.id && canAssignRole(actorRole, m.role, m.role).ok
                const about = [
                  logins.has(m.id) && `GitHub @${logins.get(m.id)}`,
                  m.roleSource === "sso" && `role from ${m.roleSourceRef ?? "sign-in provider"}`,
                  `seen ${when(m.lastSeenAt)}`,
                ].filter(Boolean)
                return (
                  <MemberRow key={m.id} userId={m.id} role={m.role} roles={options.length ? options : [m.role]} disabled={m.disabled} canManage={canManage} canFollow={logins.has(m.id) && m.roleSource === "manual" && m.role !== "owner"}>
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{m.name}</span>
                      <span className="text-muted-foreground">{m.email}</span>
                      {m.disabled && <Badge variant="outline">disabled</Badge>}
                      {!m.emailVerified && <Badge variant="outline" title="The address was typed by the person, not confirmed">email not confirmed</Badge>}
                    </p>
                    <p className="text-xs text-muted-foreground">{about.join(" · ")}</p>
                  </MemberRow>
                )
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  )
}
