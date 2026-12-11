"use client"

import { useActionState } from "react"
import { Button } from "@bodash/ui/components/button"
import { Input } from "@bodash/ui/components/input"
import { inviteMember, type UserActionState } from "@/app/users/actions"
import { CopyButton } from "./copy-button"
import { RoleSelect } from "./role-select"

export function InviteForm({ roles }: { roles: string[] }) {
  const [state, action, pending] = useActionState<UserActionState, FormData>(inviteMember, {})
  return (
    <div className="space-y-3">
      <form action={action} className="flex flex-wrap gap-2">
        <Input name="email" type="email" placeholder="Email (optional)" aria-label="Email" className="min-w-48 flex-1" />
        <RoleSelect name="role" label="Role" defaultValue="viewer" roles={roles} />
        <Button disabled={pending}>{pending ? "Creating…" : "Invite"}</Button>
      </form>
      {state.error && <p role="alert" className="text-destructive">{state.error}</p>}
      {state.link && (
        <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
          <p>{state.ok} Copy it now, it is not shown again.</p>
          <div className="flex items-center gap-2">
            <Input readOnly value={state.link} aria-label="Invitation link" className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <CopyButton value={state.link} />
          </div>
        </div>
      )}
    </div>
  )
}
