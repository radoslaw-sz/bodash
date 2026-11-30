"use client"

import { useTransition } from "react"
import { Trash2, X } from "lucide-react"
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
import { deleteView } from "@/app/actions"

/**
 * Removes a saved view and its cards on the dashboard, after a confirmation that
 * says whether the card goes too and whether the view can be added back
 * (template views can; views created by the AI or a user cannot).
 * `redirectTo` leaves a page that would no longer exist (the view itself).
 */
export function RemoveViewButton({
  viewId,
  title,
  reAddable,
  pinned,
  redirectTo,
  compact,
}: {
  viewId: string
  title: string
  reAddable: boolean
  /** The view has cards on the dashboard — they are removed with the view. */
  pinned: boolean
  redirectTo?: string
  compact?: boolean
}) {
  const [pending, startTransition] = useTransition()

  const remove = (e: React.MouseEvent) => {
    e.preventDefault() // keep the dialog open until the action is done
    const form = new FormData()
    form.set("viewId", viewId)
    if (redirectTo) form.set("redirectTo", redirectTo)
    startTransition(() => deleteView(form))
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        {compact ? (
          <Button size="icon-sm" variant="ghost" aria-label={`Remove view ${title}`} title="Remove view">
            <X />
          </Button>
        ) : (
          <Button size="sm" variant="destructive">
            <Trash2 data-icon="inline-start" /> Remove view
          </Button>
        )}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove the view “{title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {pinned && <>Its cards will also be removed from the dashboard. </>}
            {reAddable
              ? "You can add it again from Views."
              : "It was not created from a suggested view, so it cannot be added back."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={pending} onClick={remove}>
            <Trash2 data-icon="inline-start" /> {pending ? "Removing…" : pinned ? "Remove view and cards" : "Remove view"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
