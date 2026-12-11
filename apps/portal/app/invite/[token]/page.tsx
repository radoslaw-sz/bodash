import { cookies } from "next/headers"
import { looksLikeInvite } from "@bodash/core/server"
import { Button } from "@bodash/ui/components/button"
import { Field, FieldGroup, FieldLabel, FieldSeparator } from "@bodash/ui/components/field"
import { Input } from "@bodash/ui/components/input"
import { AuthError, AuthScreen, GitHubIcon } from "@/components/auth-screen"
import { getAuthConfig, getUserStore } from "@/lib/auth"
import { FLASH_COOKIE, readFlash } from "@/lib/flash"
import { githubSignInAvailable } from "@/lib/github"

/**
 * An invitation to join, or a password reset (docs/USERS.md): a one-time link an admin copies to the person. Public
 * (the person has no account yet). The form posts to ./accept.
 */
export const metadata = { title: "Invitation · BoDash" }
export const dynamic = "force-dynamic"

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const flash = readFlash((await cookies()).get(FLASH_COOKIE)?.value)
  const users = getUserStore()
  if (!getAuthConfig().enabled || !users) return <AuthScreen title="Invitation" description="Accounts need BoDash to run with Postgres and sign-in turned on." />
  const invite = looksLikeInvite(token) ? await users.invites.peek(token) : null
  if (!invite) {
    return <AuthScreen title="Invitation" description={flash?.error ?? "This link has expired or was already used. Ask an admin for a new one."} footer={<a href="/login">Back to sign in</a>} />
  }
  const reset = invite.kind === "reset"
  const github = !reset && (await githubSignInAvailable())
  return (
    <AuthScreen title={reset ? "New password" : "Join BoDash"} description={reset ? invite.email : `You are invited as ${invite.role ?? "viewer"}.`}>
      <FieldGroup>
        <AuthError message={flash?.error} />
        {github && (
          <>
            <Button asChild variant="outline" size="lg">
              <a href={`/auth/github?invite=${encodeURIComponent(token)}`}><GitHubIcon /> Join with GitHub</a>
            </Button>
            <FieldSeparator className="*:data-[slot=field-separator-content]:bg-card">or choose a password</FieldSeparator>
          </>
        )}
        <form method="post" action={`/invite/${encodeURIComponent(token)}/accept`}>
          <FieldGroup>
            {!reset && (
              <>
                <Field>
                  <FieldLabel htmlFor="name">Your name</FieldLabel>
                  <Input id="name" name="name" autoComplete="name" maxLength={80} defaultValue={flash?.name} autoFocus required />
                </Field>
                <Field>
                  <FieldLabel htmlFor="email">Email</FieldLabel>
                  <Input id="email" name="email" type="email" autoComplete="username" defaultValue={invite.email ?? flash?.email} readOnly={!!invite.email} className="read-only:text-muted-foreground" required />
                </Field>
              </>
            )}
            <Field>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <Input id="password" name="password" type="password" autoComplete="new-password" minLength={10} placeholder="At least 10 characters" autoFocus={reset} required />
            </Field>
            <Button type="submit" size="lg">{reset ? "Set password and sign in" : "Create account"}</Button>
          </FieldGroup>
        </form>
      </FieldGroup>
    </AuthScreen>
  )
}
