"use client"

import { useActionState } from "react"
import { Button } from "@bodash/ui/components/button"
import { memberAction, type UserActionState } from "@/app/users/actions"
import { CopyButton } from "./copy-button"

/** The controls of one row on the Users page: change the role (only to ones you may give), reset the password, disable. */
export function MemberControls({ userId, role, roles, disabled, canManage, canFollow = false }: { userId: string; role: string; roles: string[]; disabled: boolean; canManage: boolean; canFollow?: boolean }) {
  const [state, action, pending] = useActionState<UserActionState, FormData>(memberAction, {})
  if (!canManage) return <span className="text-xs text-muted-foreground">{role}</span>
  return (
    <div className="space-y-1">
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="userId" value={userId} />
        <select name="role" aria-label="Role" defaultValue={role} className="h-8 rounded-md border bg-background px-2 text-sm" disabled={pending}>
          {roles.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <Button size="sm" variant="outline" name="intent" value="role" disabled={pending}>Set role</Button>
        <Button size="sm" variant="outline" name="intent" value="reset" disabled={pending}>Reset password</Button>
        <Button size="sm" variant="outline" name="intent" value={disabled ? "enable" : "disable"} disabled={pending}>{disabled ? "Enable" : "Disable"}</Button>
        {canFollow && <Button size="sm" variant="ghost" name="intent" value="follow" disabled={pending}>Let GitHub manage the role</Button>}
      </form>
      {state.error && <p role="alert" className="text-xs text-destructive">{state.error}</p>}
      {state.ok && !state.link && <p className="text-xs text-muted-foreground">{state.ok}</p>}
      {state.link && (
        <p className="flex items-center gap-1 font-mono text-xs break-all">
          <span className="font-sans text-muted-foreground">{state.ok}</span> {state.link}
          <CopyButton value={state.link} />
        </p>
      )}
    </div>
  )
}
