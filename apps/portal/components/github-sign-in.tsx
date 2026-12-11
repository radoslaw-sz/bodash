"use client"

import { startTransition, useActionState, useState, useTransition } from "react"
import { ExternalLink, MoreHorizontal, Plus, RefreshCw, X } from "lucide-react"
import { Button } from "@bodash/ui/components/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@bodash/ui/components/dropdown-menu"
import { Input } from "@bodash/ui/components/input"
import { Switch } from "@bodash/ui/components/switch"
import {
  checkGitHubAccess,
  checkMembershipsNow,
  removeGitHubApp,
  removeGitHubOrg,
  saveGitHubRules,
  setGitHubDisabled,
  startGitHubApp,
  type SignInState,
} from "@/app/settings/sign-in/actions"
import { RoleSelect } from "./role-select"

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(fields)) data.set(k, v)
  return data
}

function Result({ state }: { state: SignInState }) {
  if (state.error) return <p role="alert" className="text-destructive">{state.error}</p>
  return state.ok ? <p role="status" className="text-muted-foreground">{state.ok}</p> : null
}

/** The manifest flow: GitHub takes the manifest as a form POST from the browser. */
export function CreateGitHubApp({ bodashUrl }: { bodashUrl: string }) {
  const [error, setError] = useState<string>()
  const [enterprise, setEnterprise] = useState(false)
  const [pending, start] = useTransition()
  const submit = (formData: FormData) =>
    start(async () => {
      setError(undefined)
      const r = await startGitHubApp(String(formData.get("host") ?? ""), String(formData.get("org") ?? ""))
      if ("error" in r) return setError(r.error)
      const post = document.createElement("form")
      post.method = "post"
      post.action = r.url
      const field = document.createElement("input")
      field.type = "hidden"
      field.name = "manifest"
      field.value = r.manifest
      post.append(field)
      document.body.append(post)
      post.submit()
    })
  return (
    <Card>
      <CardHeader>
        <CardTitle>Connect GitHub</CardTitle>
        <CardDescription>Your team signs in with GitHub. You need to own the organisation.</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={submit} className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Input name="org" aria-label="Organisation" placeholder="Organisation name" className="max-w-xs" required />
            <Button disabled={pending}>{pending ? "Opening GitHub…" : "Create GitHub App"}</Button>
          </div>
          {enterprise ? (
            <Input name="host" aria-label="GitHub address" placeholder="https://github.your-company.com" className="max-w-xs" />
          ) : (
            <Button type="button" variant="link" className="h-auto p-0 text-muted-foreground" onClick={() => setEnterprise(true)}>
              Using GitHub Enterprise Server?
            </Button>
          )}
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <p className="text-xs text-muted-foreground">GitHub sends people back to {bodashUrl}.</p>
        </form>
      </CardContent>
    </Card>
  )
}

export function GitHubConnection({ orgs, disabled, appUrl, installUrl, fromEnv, host, lastCheck }: {
  orgs: string[]
  disabled: boolean
  appUrl?: string
  installUrl?: string
  fromEnv: boolean
  host: string
  lastCheck?: { at: string; error?: string }
}) {
  const [pending, start] = useTransition()
  const [result, setResult] = useState<SignInState>({})
  const toggle = (on: boolean) => start(() => setGitHubDisabled(form({ disabled: on ? "0" : "1" })))
  const removeOrg = (org: string) => {
    if (confirm(`Remove ${org}? Members of no other organisation here lose access.`)) start(() => removeGitHubOrg(form({ org })))
  }
  const check = () => start(async () => setResult(await checkMembershipsNow({}, new FormData())))
  const remove = () => {
    if (confirm("Remove GitHub sign-in? People without a password will not be able to sign in.")) start(async () => setResult(await removeGitHubApp({}, new FormData())))
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>GitHub</CardTitle>
        <CardDescription>{orgs.length ? (disabled ? "Turned off" : "People can sign in with GitHub") : "Install the app to finish"}{host !== "https://github.com" && ` · ${host}`}</CardDescription>
        <CardAction>
          <Switch aria-label="Sign in with GitHub" checked={!disabled && !!orgs.length} disabled={pending || !orgs.length} onCheckedChange={toggle} />
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-2">
        {orgs.map((org) => (
          <div key={org} className="flex items-center justify-between rounded-lg border py-1 pr-1 pl-3">
            <span className="font-medium">{org}</span>
            <Button size="icon-sm" variant="ghost" aria-label={`Remove ${org}`} disabled={pending} onClick={() => removeOrg(org)}>
              <X />
            </Button>
          </div>
        ))}
        {installUrl && (
          <Button asChild variant={orgs.length ? "ghost" : "default"} size="sm">
            <a href={installUrl}><Plus /> {orgs.length ? "Add organisation" : "Install in your organisation"}</a>
          </Button>
        )}
        {fromEnv && <p className="text-xs text-muted-foreground">The app is set by BODASH_GITHUB_* variables.</p>}
        <Result state={result} />
      </CardContent>
      <CardFooter className="justify-between gap-2">
        <p className={lastCheck?.error ? "text-xs text-destructive" : "text-xs text-muted-foreground"} title={lastCheck?.error} suppressHydrationWarning>
          {lastCheck ? `${lastCheck.error ? "Last check failed" : "Memberships checked"} ${new Date(lastCheck.at).toLocaleString()}` : "Memberships are checked every 6 hours"}
        </p>
        <div className="flex gap-1">
          <Button size="sm" variant="outline" disabled={pending || disabled || !orgs.length} onClick={check}>
            <RefreshCw /> Check now
          </Button>
          {(appUrl || !fromEnv) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon-sm" variant="ghost" aria-label="More"><MoreHorizontal /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {appUrl && (
                  <DropdownMenuItem asChild>
                    <a href={appUrl} target="_blank" rel="noreferrer"><ExternalLink /> App on GitHub</a>
                  </DropdownMenuItem>
                )}
                {!fromEnv && <DropdownMenuItem variant="destructive" onSelect={remove}><X /> Remove app</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </CardFooter>
    </Card>
  )
}

export interface OrgTeams {
  org: string
  teams: { slug: string; name: string }[]
  error?: string
}

function ModeOption({ value, checked, onSelect, title, hint }: { value: string; checked: boolean; onSelect: () => void; title: string; hint: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors has-checked:border-primary has-checked:bg-muted/50">
      <input type="radio" name="mode" value={value} checked={checked} onChange={onSelect} className="mt-1 accent-primary" />
      <span>
        <span className="block font-medium">{title}</span>
        <span className="text-muted-foreground">{hint}</span>
      </span>
    </label>
  )
}

export function GitHubRules({ mode: saved, defaultRole, pkce, enterprise, mapped, orgs, roles }: {
  mode: string
  defaultRole: string
  pkce: boolean
  enterprise: boolean
  mapped: { org: string; team: string; role: string }[]
  orgs: OrgTeams[]
  roles: string[]
}) {
  const [state, action, pending] = useActionState<SignInState, FormData>(saveGitHubRules, {})
  const [mode, setMode] = useState(saved)
  // Not `<form action>`: React resets the form after it, and the picks would jump back on screen.
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    startTransition(() => action(data))
  }
  const roleOf = (org: string, team: string) => mapped.find((m) => m.org === org && m.team === team)?.role ?? ""
  const members = mode === "members"
  const keep = (list: typeof mapped) => list.map((m) => <input key={`${m.org}/${m.team}`} type="hidden" name={`team:${m.org}:${m.team}`} value={m.role} />)
  return (
    <form onSubmit={save}>
      <Card>
        <CardHeader>
          <CardTitle>Who can sign in</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            <ModeOption value="invited" checked={!members} onSelect={() => setMode("invited")} title="Invited people" hint="You invite them under Users." />
            <ModeOption value="members" checked={members} onSelect={() => setMode("members")} title="Whole organisation" hint="Accounts are made at first sign-in." />
          </div>
          {members ? (
            <>
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium">Role for new people</span>
                <RoleSelect name="defaultRole" label="Role for new people" defaultValue={defaultRole} roles={["viewer", "editor"]} />
              </div>
              <div className="space-y-2 border-t pt-4">
                <p className="font-medium">Team roles <span className="font-normal text-muted-foreground">· the highest wins</span></p>
                {orgs.map((o) => (
                  <div key={o.org} className="space-y-2">
                    {orgs.length > 1 && <p className="text-xs text-muted-foreground">{o.org}</p>}
                    {o.error && <p className="text-xs text-destructive">Teams could not be listed: {o.error}</p>}
                    {/* What cannot be shown must not be lost by saving. */}
                    {o.error && keep(mapped.filter((m) => m.org === o.org))}
                    {!o.error && !o.teams.length && <p className="text-muted-foreground">No teams in {o.org}.</p>}
                    {o.teams.map((t) => (
                      <div key={t.slug} className="flex items-center justify-between gap-3">
                        <span>{t.name}</span>
                        <RoleSelect name={`team:${o.org}:${t.slug}`} label={`Role of ${t.name}`} defaultValue={roleOf(o.org, t.slug)} roles={roles} none />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <input type="hidden" name="defaultRole" value={defaultRole} />
              {keep(mapped)}
            </>
          )}
          {enterprise ? (
            <label className="flex items-center justify-between gap-3 border-t pt-4">
              <span>Use PKCE <span className="text-muted-foreground">· off if your server refuses it</span></span>
              <Switch name="pkce" defaultChecked={pkce} />
            </label>
          ) : (
            pkce && <input type="hidden" name="pkce" value="on" />
          )}
        </CardContent>
        <CardFooter className="justify-end gap-3">
          <Result state={state} />
          <Button disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        </CardFooter>
      </Card>
    </form>
  )
}

export function CheckGitHubAccess() {
  const [state, action, pending] = useActionState<SignInState, FormData>(checkGitHubAccess, {})
  return (
    <Card>
      <CardHeader>
        <CardTitle>Preview access</CardTitle>
        <CardDescription>See what a GitHub user would get.</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="space-y-2">
          <div className="flex gap-2">
            <Input name="login" aria-label="GitHub login" placeholder="GitHub login" className="max-w-xs" required />
            <Button variant="outline" disabled={pending}>Check</Button>
          </div>
          <Result state={state} />
        </form>
      </CardContent>
    </Card>
  )
}
