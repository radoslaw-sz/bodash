"use client"

import { useActionState } from "react"
import { Button } from "@bodash/ui/components/button"
import { Input } from "@bodash/ui/components/input"
import { changeName, changePassword, signOutEverywhere, type AccountState } from "@/app/account/actions"

function Result({ state }: { state: AccountState }) {
  if (state.error) return <p role="alert" className="text-sm text-destructive">{state.error}</p>
  return state.ok ? <p role="status" className="text-sm text-muted-foreground">{state.ok}</p> : null
}

export function NameForm({ name }: { name: string }) {
  const [state, action, pending] = useActionState<AccountState, FormData>(changeName, {})
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input name="name" defaultValue={name} aria-label="Name" autoComplete="name" maxLength={80} required className="max-w-xs" />
        <Button disabled={pending}>Save</Button>
      </div>
      <Result state={state} />
    </form>
  )
}

export function PasswordForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState<AccountState, FormData>(changePassword, {})
  return (
    <form action={action} className="max-w-xs space-y-2">
      {/* For password managers: which account the new password belongs to. */}
      <input type="email" name="email" value={email} autoComplete="username" readOnly hidden />
      <Input type="password" name="current" aria-label="Current password" placeholder="Current password" autoComplete="current-password" required />
      <Input type="password" name="password" aria-label="New password" placeholder="New password (10+ characters)" autoComplete="new-password" minLength={10} required />
      <Button disabled={pending}>{pending ? "Changing…" : "Change password"}</Button>
      <Result state={state} />
    </form>
  )
}

export function SignOutEverywhereForm() {
  const [state, action, pending] = useActionState<AccountState, FormData>(signOutEverywhere, {})
  return (
    <form action={action} className="space-y-2">
      <Button variant="outline" disabled={pending}>Sign out everywhere else</Button>
      <Result state={state} />
    </form>
  )
}
