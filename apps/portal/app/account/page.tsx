import Link from "next/link"
import { cookies } from "next/headers"
import { readBlob } from "@bodash/core/server"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { FirstPasswordForm, LinkGitHubForm, NameForm, PasswordForm, ProveWithGitHubForm, SignOutEverywhereForm, UnlinkForm } from "@/components/account-forms"
import { PageHeader } from "@/components/page-header"
import { currentActor } from "@/lib/actor"
import { getAuthConfig, getUserStore } from "@/lib/auth"
import { githubSettings, githubSignInAvailable } from "@/lib/github"
import { SET_PASSWORD_COOKIE } from "@/lib/github-flow"

export const metadata = { title: "Account" }
export const dynamic = "force-dynamic"

const tokensNote = (
  <>
    API tokens keep working: revoke them in <Link href="/tokens" className="underline">API tokens</Link>.
  </>
)

export default async function AccountPage() {
  const actor = await currentActor()
  const member = actor?.kind === "user" && actor.id ? await getUserStore()?.get(actor.id) : null
  if (!member) {
    return (
      <>
        <PageHeader title="Account" description="Your name and password." />
        <p className="p-6 text-sm text-muted-foreground">
          {actor?.kind === "break-glass"
            ? "You are signed in with the instance password. It has no profile: it is changed where BoDash is deployed (BODASH_ADMIN_PASSWORD, see DEPLOY.md)."
            : "There is no personal account here."}
        </p>
      </>
    )
  }
  const github = await githubSignInAvailable()
  const identities = await getUserStore()!.identities.list(member.id)
  const provider = github ? (await githubSettings())!.provider : undefined
  const linked = identities.find((i) => i.provider === provider)
  const config = getAuthConfig()
  const proven = config.enabled && readBlob<{ userId: string }>(config.secret, "set-password", (await cookies()).get(SET_PASSWORD_COOKIE)?.value)?.userId === member.id
  return (
    <>
      <PageHeader title="Account" description={`${member.email} · ${member.role}`} />
      <div className="space-y-6 p-6">
        <Card>
          <CardHeader>
            <CardTitle>Name</CardTitle>
            <CardDescription>Shown to others, for example as the author of a view.</CardDescription>
          </CardHeader>
          <CardContent>
            <NameForm name={member.name} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Password</CardTitle>
            <CardDescription>Changing it signs out your other sessions. {tokensNote}</CardDescription>
          </CardHeader>
          <CardContent>
            {member.hasPassword ? (
              <PasswordForm email={member.email} />
            ) : proven ? (
              <FirstPasswordForm email={member.email} />
            ) : linked ? (
              <ProveWithGitHubForm />
            ) : (
              <p className="text-sm text-muted-foreground">This account has no password. Ask an admin for a reset link.</p>
            )}
          </CardContent>
        </Card>
        {(github || !!identities.length) && (
          <Card>
            <CardHeader>
              <CardTitle>Sign-in methods</CardTitle>
              <CardDescription>Accounts elsewhere that sign you in here.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {identities.map((i) => (
                <UnlinkForm key={i.provider} provider={i.provider} label={`${i.provider.replace(/^github:(.+)$/, "GitHub ($1)").replace(/^github$/, "GitHub")} @${i.login ?? i.subject}`} />
              ))}
              {github && !linked && <LinkGitHubForm />}
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader>
            <CardTitle>Sessions</CardTitle>
            <CardDescription>Signs out every other browser. {tokensNote}</CardDescription>
          </CardHeader>
          <CardContent>
            <SignOutEverywhereForm />
          </CardContent>
        </Card>
      </div>
    </>
  )
}
