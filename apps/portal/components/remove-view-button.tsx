"use client"

import { X } from "lucide-react"
import { Button } from "@devportal/ui/components/button"
import { deleteView } from "@/app/actions"

/**
 * Removes a view from the dashboard. Template views can simply be added again;
 * views created by the AI or a user have no template behind them, so ask first.
 * `redirectTo` leaves a page that would no longer exist (the view itself).
 */
export function RemoveViewButton({
  viewId,
  title,
  reAddable,
  redirectTo,
  compact,
}: {
  viewId: string
  title: string
  reAddable: boolean
  redirectTo?: string
  compact?: boolean
}) {
  return (
    <form
      action={deleteView}
      onSubmit={(e) => {
        if (!reAddable && !window.confirm(`Remove “${title}” from the dashboard? It was not created from a suggested view, so it cannot be added back.`)) e.preventDefault()
      }}
    >
      <input type="hidden" name="viewId" value={viewId} />
      {redirectTo && <input type="hidden" name="redirectTo" value={redirectTo} />}
      {compact ? (
        <Button type="submit" size="icon-sm" variant="ghost" aria-label={`Remove ${title} from dashboard`} title="Remove from dashboard">
          <X />
        </Button>
      ) : (
        <Button type="submit" size="sm" variant="outline">
          <X data-icon="inline-start" /> Remove from dashboard
        </Button>
      )}
    </form>
  )
}
