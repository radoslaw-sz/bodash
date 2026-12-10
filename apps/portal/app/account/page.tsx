import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { NameForm, PasswordForm, SignOutEverywhereForm } from "@/components/account-forms"
import { PageHeader } from "@/components/page-header"
import { currentActor } from "@/lib/actor"
import { getUserStore } from "@/lib/auth"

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
          <CardContent>{member.hasPassword ? <PasswordForm email={member.email} /> : <p className="text-sm text-muted-foreground">This account signs in with {member.joinedVia === "github" ? "GitHub" : "your sign-in provider"}.</p>}</CardContent>
        </Card>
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
