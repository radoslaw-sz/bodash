"use client"

import { useActionState, useState, useTransition } from "react"
import { Button } from "@bodash/ui/components/button"
import { Input } from "@bodash/ui/components/input"
import { checkGitHubAccess, checkMembershipsNow, removeGitHubApp, saveGitHubRules, startGitHubApp, type SignInState } from "@/app/settings/sign-in/actions"

function Result({ state }: { state: SignInState }) {
  if (state.error) return <p role="alert" className="text-sm text-destructive">{state.error}</p>
  return state.ok ? <p role="status" className="text-sm text-muted-foreground">{state.ok}</p> : null
}

const SELECT = "h-9 rounded-md border bg-background px-2 text-sm"

/** The manifest flow: GitHub takes the manifest as a form POST from the browser. */
export function CreateGitHubApp() {
  const [error, setError] = useState<string>()
  const [pending, start] = useTransition()
  const submit = (formData: FormData) =>
    start(async () => {
      setError(undefined)
      const r = await startGitHubApp(String(formData.get("host") ?? ""), String(formData.get("org") ?? ""))
      if ("error" in r) return setError(r.error)
      const form = document.createElement("form")
      form.method = "post"
      form.action = r.url
      const field = document.createElement("input")
      field.type = "hidden"
      field.name = "manifest"
      field.value = r.manifest
      form.append(field)
      document.body.append(form)
      form.submit()
    })
  return (
    <form action={submit} className="max-w-sm space-y-2">
      <Input name="org" aria-label="Organisation" placeholder="Your GitHub organisation" required />
      <Input name="host" aria-label="GitHub address" placeholder="github.com (or your Enterprise Server address)" />
      <Button disabled={pending}>{pending ? "Opening GitHub…" : "Create GitHub App"}</Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  )
}

export interface OrgTeams {
  org: string
  teams: { slug: string; name: string }[]
  error?: string
}

export function GitHubRules({ mode, defaultRole, pkce, mapped, orgs, roles }: { mode: string; defaultRole: string; pkce: boolean; mapped: { org: string; team: string; role: string }[]; orgs: OrgTeams[]; roles: string[] }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(saveGitHubRules, {})
  const roleOf = (org: string, team: string) => mapped.find((m) => m.org === org && m.team === team)?.role ?? ""
  return (
    <form action={action} className="space-y-4 text-sm">
      <fieldset className="space-y-1">
        <legend className="mb-1 font-medium">Who gets in</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="mode" value="invited" defaultChecked={mode === "invited"} />
          Invited people only. GitHub replaces their password.
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="mode" value="members" defaultChecked={mode === "members"} />
          Every member of the organisations below joins by signing in.
        </label>
      </fieldset>
      <label className="flex flex-wrap items-center gap-2">
        Role for someone who joins and is in no team below
        <select name="defaultRole" defaultValue={defaultRole} className={SELECT}>
          <option value="viewer">viewer</option>
          <option value="editor">editor</option>
        </select>
      </label>
      <div className="space-y-2">
        <p className="font-medium">Roles from teams</p>
        <p className="text-muted-foreground">The highest wins. A role an admin sets by hand stays until you hand it back under Users.</p>
        {orgs.map((o) => (
          <div key={o.org} className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{o.org}</p>
            {o.error && <p className="text-xs text-destructive">Teams could not be listed: {o.error}</p>}
            {/* What cannot be shown must not be lost by saving. */}
            {o.error && mapped.filter((m) => m.org === o.org).map((m) => <input key={m.team} type="hidden" name={`team:${o.org}:${m.team}`} value={m.role} />)}
            {!o.error && !o.teams.length && <p className="text-xs text-muted-foreground">No teams.</p>}
            {o.teams.map((t) => (
              <label key={t.slug} className="flex max-w-sm items-center justify-between gap-2">
                {t.name}
                <select name={`team:${o.org}:${t.slug}`} defaultValue={roleOf(o.org, t.slug)} className={SELECT}>
                  <option value="">no role</option>
                  {roles.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
            ))}
          </div>
        ))}
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="pkce" defaultChecked={pkce} />
        Use PKCE (turn off only if your Enterprise Server refuses it)
      </label>
      <Button disabled={pending}>Save</Button>
      <Result state={state} />
    </form>
  )
}

export function CheckGitHubAccess() {
  const [state, action, pending] = useActionState<SignInState, FormData>(checkGitHubAccess, {})
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Input name="login" aria-label="GitHub login" placeholder="GitHub login" className="max-w-xs" required />
        <Button variant="outline" disabled={pending}>Check</Button>
      </div>
      <Result state={state} />
    </form>
  )
}

export function CheckMembershipsNow() {
  const [state, action, pending] = useActionState<SignInState, FormData>(checkMembershipsNow, {})
  return (
    <form action={action} className="space-y-2">
      <Button size="sm" variant="outline" disabled={pending}>{pending ? "Checking…" : "Check memberships now"}</Button>
      <Result state={state} />
    </form>
  )
}

export function RemoveGitHubApp() {
  const [state, action, pending] = useActionState<SignInState, FormData>(removeGitHubApp, {})
  return (
    <form action={action} className="space-y-2" onSubmit={(e) => !confirm("Remove GitHub sign-in? People without a password will not be able to sign in.") && e.preventDefault()}>
      <Button variant="outline" disabled={pending}>Remove the app</Button>
      <Result state={state} />
    </form>
  )
}
