import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { Button } from "@bodash/ui/components/button"
import { Field, FieldGroup, FieldLabel, FieldSeparator } from "@bodash/ui/components/field"
import { Input } from "@bodash/ui/components/input"
import { AuthError, AuthScreen, GitHubIcon } from "@/components/auth-screen"
import { getAuthConfig, getBreakGlassMode, getUserStore } from "@/lib/auth"
import { safeNext } from "@/lib/auth-pages"
import { FLASH_COOKIE, readFlash } from "@/lib/flash"
import { githubSignInAvailable } from "@/lib/github"

export const metadata = { title: "Sign in · BoDash" }
export const dynamic = "force-dynamic"

/** The form posts to ./submit. `instance` = only the instance password (a link below the accounts form). */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; instance?: string }> }) {
  if (!getAuthConfig().enabled) redirect("/")
  const params = await searchParams
  const next = safeNext(params.next)
  const instance = params.instance === "1"
  const flash = readFlash((await cookies()).get(FLASH_COOKIE)?.value)
  const users = getUserStore()
  const hasAccounts = !!users && (await users.list()).length > 0
  const accounts = hasAccounts && !instance
  const instanceOk = getBreakGlassMode() === "form"
  const password = accounts || instanceOk || instance
  // GitHub first when it is set up; the password form stays below it.
  const github = !instance && (await githubSignInAvailable())
  const to = `next=${encodeURIComponent(next)}`
  return (
    <AuthScreen
      title="Sign in"
      footer={
        accounts && instanceOk ? <a href={`/login?instance=1&${to}`}>Use the instance password</a> : !accounts && hasAccounts && password ? <a href={`/login?${to}`}>Sign in with an account</a> : null
      }
    >
      <FieldGroup>
        <AuthError message={flash?.error} />
        {github && (
          <Button asChild variant="outline" size="lg">
            <a href={`/auth/github?${to}`}><GitHubIcon /> Sign in with GitHub</a>
          </Button>
        )}
        {github && password && <FieldSeparator className="*:data-[slot=field-separator-content]:bg-card">or</FieldSeparator>}
        {password ? (
          <form method="post" action="/login/submit">
            <input type="hidden" name="next" value={next} />
            <FieldGroup>
              {accounts && (
                <Field>
                  <FieldLabel htmlFor="email">Email</FieldLabel>
                  <Input id="email" name="email" type="email" autoComplete="username" defaultValue={flash?.email} autoFocus required />
                </Field>
              )}
              <Field>
                <FieldLabel htmlFor="password">{accounts ? "Password" : hasAccounts || instance ? "Instance password" : "Admin password"}</FieldLabel>
                <Input id="password" name="password" type="password" autoComplete="current-password" autoFocus={!accounts} required />
              </Field>
              <Button type="submit" size="lg">Sign in</Button>
            </FieldGroup>
          </form>
        ) : (
          <p className="text-center text-sm text-muted-foreground">
            Accounts only here. Ask an admin for an invitation, or run <code>bodash open</code> on the machine that runs BoDash.
          </p>
        )}
      </FieldGroup>
    </AuthScreen>
  )
}
