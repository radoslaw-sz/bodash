import { installUrl } from "@bodash/core/server"
import { CheckGitHubAccess, CreateGitHubApp, GitHubConnection, GitHubRules, type OrgTeams } from "@/components/github-sign-in"
import { PageHeader } from "@/components/page-header"
import { currentActor } from "@/lib/actor"
import { roleAtLeast } from "@/lib/auth"
import { callbackUrl, getSignInStore, githubClient, githubSettings, installationToken, type GitHubSettings } from "@/lib/github"
import { portalUrl } from "@/lib/gateway"

export const metadata = { title: "Single sign-on" }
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
    <PageHeader title="Single sign-on" description="How your team gets in." />
    <div className="max-w-2xl space-y-4 p-6 text-sm">{body}</div>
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
  if (!settings) return shell(<CreateGitHubApp bodashUrl={portalUrl()} />)

  const orgs = await teamsOf(settings)
  const moved = settings.callbackUrl && settings.callbackUrl !== callbackUrl(portalUrl())
  return shell(
    <>
      {moved && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3">
          BoDash moved. In the app on GitHub, set the callback URL to <code>{callbackUrl(portalUrl())}</code>.
        </p>
      )}
      <GitHubConnection
        orgs={settings.orgs.map((o) => o.login)}
        disabled={settings.disabled}
        appUrl={settings.htmlUrl}
        installUrl={settings.slug ? installUrl(settings.host, settings.slug) : undefined}
        fromEnv={settings.fromEnv}
        host={settings.host}
        lastCheck={settings.lastSync && { at: settings.lastSync.at, error: settings.lastSync.error }}
      />
      {!!settings.orgs.length && (
        <>
          <GitHubRules
            mode={settings.mode}
            defaultRole={settings.defaultRole}
            pkce={settings.pkce}
            enterprise={settings.host !== "https://github.com"}
            mapped={settings.teams}
            orgs={orgs}
            roles={["viewer", "editor", "admin"]}
          />
          <CheckGitHubAccess />
        </>
      )}
    </>,
  )
}
