"use client"

import { useActionState } from "react"
import { Button } from "@bodash/ui/components/button"
import { Input } from "@bodash/ui/components/input"
import { inviteMember, type UserActionState } from "@/app/users/actions"
import { CopyButton } from "./copy-button"

export function InviteForm({ roles }: { roles: string[] }) {
  const [state, action, pending] = useActionState<UserActionState, FormData>(inviteMember, {})
  return (
    <div className="space-y-3">
      <form action={action} className="flex flex-wrap items-center gap-2">
        <Input name="email" type="email" placeholder="Email (optional: then it is fixed)" aria-label="Email" className="max-w-xs" />
        <select name="role" aria-label="Role" defaultValue="viewer" className="h-9 rounded-md border bg-background px-2 text-sm">
          {roles.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <Button disabled={pending}>{pending ? "Creating…" : "Create invitation"}</Button>
      </form>
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      {state.link && (
        <div className="space-y-1 rounded-lg border bg-muted/40 p-3 text-sm">
          <p>{state.ok} Copy the link now, it is not shown again:</p>
          <p className="flex items-center gap-1 font-mono text-xs break-all">{state.link}<CopyButton value={state.link} /></p>
        </div>
      )}
    </div>
  )
}
