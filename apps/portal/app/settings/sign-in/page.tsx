import { Badge } from "@bodash/ui/components/badge"
import { Button } from "@bodash/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { installUrl } from "@bodash/core/server"
import { CheckGitHubAccess, CheckMembershipsNow, CreateGitHubApp, GitHubRules, RemoveGitHubApp, type OrgTeams } from "@/components/github-sign-in"
import { PageHeader } from "@/components/page-header"
import { currentActor } from "@/lib/actor"
import { roleAtLeast } from "@/lib/auth"
import { callbackUrl, getSignInStore, githubClient, githubSettings, installationToken, type GitHubSettings } from "@/lib/github"
import { portalUrl } from "@/lib/gateway"
import { removeGitHubOrg, setGitHubDisabled } from "./actions"

export const metadata = { title: "Sign-in" }
export const dynamic = "force-dynamic"

const teamsOf = (s: GitHubSettings): Promise<OrgTeams[]> =>
  Promise.all(
    s.orgs.map(async (o) => {
      try {
        const teams = await githubClient(s.host).teams(await installationToken(s, o), o.login)
        return { org: o.login, teams: teams.map((t) => ({ slug: t.slug, name: t.name })) }
      } catch (e) {
        return { org: o.login, teams: [], error: (e as Error).message }
      }
    }),
  )

const shell = (body: React.ReactNode) => (
  <>
    <PageHeader title="Sign-in" description="How people get into this BoDash besides a password." />
    <div className="space-y-6 p-6 text-sm">{body}</div>
  </>
)

export default async function SignInPage() {
  const actor = await currentActor()
  if (!actor || !roleAtLeast(actor.role, "admin")) return shell(<p className="text-muted-foreground">This page is for admins.</p>)
  if (!getSignInStore()) return shell(<p className="text-muted-foreground">Accounts are stored in Postgres: set <code>BODASH_DATABASE_URL</code>.</p>)
  let settings: GitHubSettings | null
  try {
    settings = await githubSettings()
  } catch (e) {
    return shell(<p role="alert" className="text-destructive">{(e as Error).message}</p>)
  }

  if (!settings) {
    return shell(
      <Card>
        <CardHeader>
          <CardTitle>Sign in with GitHub</CardTitle>
          <CardDescription>
            GitHub creates an app for this BoDash, which may only read who is in your organisation and their email addresses. Then you install it there.
            You need to be an owner of the organisation. This BoDash is at <code>{portalUrl()}</code>: set <code>BODASH_URL</code> first if people reach it elsewhere.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CreateGitHubApp />
        </CardContent>
      </Card>,
    )
  }

  const orgs = await teamsOf(settings)
  const moved = settings.callbackUrl && settings.callbackUrl !== callbackUrl(portalUrl())
  const install = settings.slug ? installUrl(settings.host, settings.slug) : undefined
  return shell(
    <>
      {moved && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3">
          The app sends people back to <code>{settings.callbackUrl}</code>, but this BoDash is now at <code>{portalUrl()}</code>. Change the callback URL to{" "}
          <code>{callbackUrl(portalUrl())}</code> in the app&apos;s settings on GitHub.
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            GitHub App
            {settings.disabled ? <Badge variant="outline">off</Badge> : settings.orgs.length ? <Badge variant="secondary">on</Badge> : <Badge variant="outline">not installed yet</Badge>}
          </CardTitle>
          <CardDescription>
            {settings.host}
            {settings.htmlUrl && <> · <a href={settings.htmlUrl} className="underline" target="_blank" rel="noreferrer">the app on GitHub</a></>}
            {settings.fromEnv && " · set by the environment (BODASH_GITHUB_*)"}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {settings.orgs.map((o) => (
            <form key={o.login} action={removeGitHubOrg} className="flex items-center gap-3">
              <input type="hidden" name="org" value={o.login} />
              <span className="font-medium">{o.login}</span>
              <Button size="sm" variant="ghost">Remove</Button>
            </form>
          ))}
          {install && (
            <p>
              <a href={install} className="underline">{settings.orgs.length ? "Install in another organisation" : "Install it in your organisation to finish"}</a>
            </p>
          )}
          {settings.lastSync && (
            <p className={settings.lastSync.ok ? "text-muted-foreground" : "text-destructive"}>
              {settings.lastSync.ok ? "Memberships last checked" : "The last membership check failed"} {new Date(settings.lastSync.at).toLocaleString()}
              {settings.lastSync.error && `: ${settings.lastSync.error}`}
            </p>
          )}
          {!!settings.orgs.length && (
            <>
              <p className="text-muted-foreground">Checked every 6 hours. Someone in none of these organisations loses access: removing one here does that to its members.</p>
              {!settings.disabled && <CheckMembershipsNow />}
            </>
          )}
          <form action={setGitHubDisabled}>
            <input type="hidden" name="disabled" value={settings.disabled ? "0" : "1"} />
            <Button size="sm" variant="outline">{settings.disabled ? "Turn GitHub sign-in on" : "Turn GitHub sign-in off"}</Button>
          </form>
        </CardContent>
      </Card>
      {!!settings.orgs.length && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Rules</CardTitle>
            </CardHeader>
            <CardContent>
              <GitHubRules mode={settings.mode} defaultRole={settings.defaultRole} pkce={settings.pkce} mapped={settings.teams} orgs={orgs} roles={["viewer", "editor", "admin"]} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Check someone</CardTitle>
              <CardDescription>What signing in with GitHub would give them, without doing it.</CardDescription>
            </CardHeader>
            <CardContent>
              <CheckGitHubAccess />
            </CardContent>
          </Card>
        </>
      )}
      {!settings.fromEnv && <RemoveGitHubApp />}
    </>,
  )
}
