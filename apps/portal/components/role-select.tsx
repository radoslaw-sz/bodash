"use client"

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@bodash/ui/components/select"

const NONE = "none"
const ABOUT: Record<string, string> = { viewer: "Reads", editor: "Changes views", admin: "Manages people", owner: "Can make owners" }

/** A role dropdown that works inside a form (`name`) or on its own (`onChange`). With `none`, "no role" submits "none". */
export function RoleSelect({ roles, name, value, defaultValue, onChange, none, disabled, label, className = "w-32" }: {
  roles: string[]
  name?: string
  value?: string
  defaultValue?: string
  onChange?: (role: string) => void
  none?: boolean
  disabled?: boolean
  label: string
  className?: string
}) {
  return (
    <Select name={name} value={value} defaultValue={defaultValue || (none ? NONE : undefined)} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        {none && <SelectItem value={NONE}>No role</SelectItem>}
        {roles.map((r) => <SelectItem key={r} value={r} description={ABOUT[r]}>{r}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}
