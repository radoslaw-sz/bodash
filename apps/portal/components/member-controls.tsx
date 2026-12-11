"use client"

import { useState, useTransition } from "react"
import { Check, KeyRound, MoreHorizontal, RefreshCw, UserCheck, UserX } from "lucide-react"
import { Button } from "@bodash/ui/components/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@bodash/ui/components/dropdown-menu"
import { memberAction, type UserActionState } from "@/app/users/actions"
import { CopyButton } from "./copy-button"
import { RoleSelect } from "./role-select"

/** One row of the Users page: the role (saved on pick, only roles you may give) and a menu with the rest. */
export function MemberRow({ userId, role, roles, disabled, canManage, canFollow = false, children }: { userId: string; role: string; roles: string[]; disabled: boolean; canManage: boolean; canFollow?: boolean; children: React.ReactNode }) {
  const [state, setState] = useState<UserActionState>({})
  const [pending, start] = useTransition()
  const run = (intent: string, extra: Record<string, string> = {}) =>
    start(async () => {
      const data = new FormData()
      for (const [k, v] of Object.entries({ userId, intent, ...extra })) data.set(k, v)
      setState(await memberAction({}, data))
    })
  return (
    <div className="space-y-2 py-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">{children}</div>
        {canManage ? (
          <>
            <RoleSelect label="Role" value={role} roles={roles} disabled={pending} onChange={(next) => run("role", { role: next })} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon-sm" variant="ghost" aria-label="More" disabled={pending}><MoreHorizontal /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onSelect={() => run("reset")}><KeyRound /> Reset password</DropdownMenuItem>
                {canFollow && <DropdownMenuItem onSelect={() => run("follow")}><RefreshCw /> Take role from GitHub</DropdownMenuItem>}
                {disabled ? (
                  <DropdownMenuItem onSelect={() => run("enable")}><UserCheck /> Enable</DropdownMenuItem>
                ) : (
                  <DropdownMenuItem variant="destructive" onSelect={() => run("disable")}><UserX /> Disable</DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : (
          <span className="pr-10 text-muted-foreground">{role}</span>
        )}
      </div>
      {state.error && <p role="alert" className="text-destructive">{state.error}</p>}
      {state.ok && !state.link && <p role="status" className="flex items-center gap-1 text-muted-foreground"><Check className="size-3.5" /> {state.ok}</p>}
      {state.link && (
        <div className="space-y-1 rounded-lg border bg-muted/40 p-3">
          <p>{state.ok}</p>
          <p className="flex items-center gap-1 font-mono text-xs break-all">{state.link}<CopyButton value={state.link} /></p>
        </div>
      )}
    </div>
  )
}
