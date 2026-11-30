"use client"

import { useTransition } from "react"
import { Trash2 } from "lucide-react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@bodash/ui/components/alert-dialog"
import { Button } from "@bodash/ui/components/button"
import { toast } from "@bodash/ui/components/sonner"
import { deleteConnection, setRepoConnection } from "@/app/actions"

/** Removes an account after a confirmation that says where its repositories go. */
export function RemoveConnectionButton({ id, label, fallback, repos }: { id: string; label: string; /** Account repositories switch to; none = the integration disconnects. */ fallback?: string; repos: number }) {
  const [pending, startTransition] = useTransition()
  return (
    <AlertDialog>
      {/* Sits inside a <summary>: keep the click from toggling it (the trigger has already opened the dialog). */}
      <span onClick={(e) => e.preventDefault()}>
        <AlertDialogTrigger asChild>
          <Button size="icon-xs" variant="ghost" title="Remove account" aria-label={`Remove account ${label}`}>
            <Trash2 />
          </Button>
        </AlertDialogTrigger>
      </span>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove the account “{label}”?</AlertDialogTitle>
          <AlertDialogDescription>
            Its credentials are deleted from the Portal.{" "}
            {fallback
              ? `${repos ? `${repos} ${repos === 1 ? "repository reads" : "repositories read"} through it and will switch to ${fallback}. ` : ""}Views narrowed to this account will show an error until you change their scope.`
              : "It is the integration's only account — views fall back to sample data."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={(e) => {
              e.preventDefault()
              startTransition(async () => {
                await deleteConnection(id)
                toast(`Removed account “${label}”`)
              })
            }}
          >
            <Trash2 data-icon="inline-start" /> {pending ? "Removing…" : "Remove account"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Which account reads a repository for one integration — shown only when there are 2+ accounts. */
export function RepoConnectionSelect({
  repoId,
  connectorId,
  value,
  picked,
  primary,
  options,
}: {
  repoId: string
  connectorId: string
  /** Connection the repository uses now. */
  value: string
  /** The user chose it (vs. the integration's primary account). */
  picked: boolean
  /** Account used when nothing is picked. */
  primary: string
  options: { id: string; label: string }[]
}) {
  const [pending, startTransition] = useTransition()
  return (
    <select
      aria-label="Account that reads this repository"
      className="h-7 rounded-md border bg-background px-2 text-xs disabled:opacity-50"
      value={picked ? value : ""}
      disabled={pending}
      onChange={(e) => startTransition(() => setRepoConnection(repoId, connectorId, e.target.value))}
    >
      <option value="">{`Primary — ${options.find((o) => o.id === primary)?.label ?? primary}`}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>{o.label}</option>
      ))}
    </select>
  )
}
