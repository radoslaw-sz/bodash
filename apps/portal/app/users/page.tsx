import { Badge } from "@bodash/ui/components/badge"
import { Button } from "@bodash/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { canAssignRole, countsAsSeat, DEFAULT_WORKSPACE_ID, getEntitlements, ROLES } from "@bodash/core/server"
import { InviteForm } from "@/components/invite-form"
import { MemberControls } from "@/components/member-controls"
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
      <PageHeader title="Users" description="Who can sign in to this BoDash, and what they may do." />
      <div className="space-y-6 p-6">
        <Card>
          <CardHeader>
            <CardTitle>Invite someone</CardTitle>
            <CardDescription>
              <b>viewer</b> reads; <b>editor</b> also changes views, the dashboard and scans; <b>admin</b> also manages people, connections and tokens; <b>owner</b> can also make owners.
              {Number.isFinite(max) && ` Seats (editors and above): ${seats} of ${max}.`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <InviteForm roles={giveable()} />
            {!!invites.length && (
              <div className="mt-4 space-y-1 text-sm">
                <p className="text-xs font-medium text-muted-foreground">Waiting</p>
                {invites.map((i) => (
                  <form key={i.id} action={revokeInvite} className="flex flex-wrap items-center gap-3 border-b py-1.5 last:border-0">
                    <input type="hidden" name="id" value={i.id} />
                    <span>{i.kind === "reset" ? `Password reset for ${i.email}` : (i.email ?? "Anyone with the link")}</span>
                    {i.role && <Badge variant="secondary">{i.role}</Badge>}
                    <span className="ml-auto text-xs text-muted-foreground">expires {when(i.expiresAt)}</span>
                    <Button size="sm" variant="outline">Revoke</Button>
                  </form>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>People</CardTitle>
            <CardDescription>
              {mode === "off" ? "The instance password is turned off." : mode === "cli-only" ? "The instance password works only through `bodash open`." : "The instance password also signs in, as owner. Create your own account and, when you are ready, set BODASH_BREAK_GLASS=cli-only."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {!members.length && <p className="text-muted-foreground">No accounts yet. Invite yourself first: pick <b>owner</b>, open the link, and from then on sign in with your email.</p>}
            {members.map((m) => {
              const options = giveable(m)
              const canManage = options.length > 0 && m.id !== actor.id && canAssignRole(actorRole, m.role, m.role).ok
              return (
                <div key={m.id} className="space-y-1 border-b pb-3 last:border-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{m.name}</span>
                    <span className="text-muted-foreground">{m.email}</span>
                    {m.disabled && <Badge variant="outline">disabled</Badge>}
                    {logins.has(m.id) && <Badge variant="outline">GitHub @{logins.get(m.id)}</Badge>}
                    {!m.emailVerified && <Badge variant="outline" title="The address was typed by the person, not confirmed">email not confirmed</Badge>}
                    {m.roleSource === "sso" && <Badge variant="outline" title={m.roleSourceRef ?? undefined}>role from {m.roleSourceRef ?? "sign-in provider"}</Badge>}
                    {countsAsSeat(m.role) && <Badge variant="secondary">seat</Badge>}
                    <span className="ml-auto text-xs text-muted-foreground">joined via {m.joinedVia} · last seen {when(m.lastSeenAt)}</span>
                  </div>
                  <MemberControls userId={m.id} role={m.role} roles={options.length ? options : [m.role]} disabled={m.disabled} canManage={canManage} canFollow={logins.has(m.id) && m.roleSource === "manual" && m.role !== "owner"} />
                </div>
              )
            })}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
