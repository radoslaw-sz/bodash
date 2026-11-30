"use client"

import { useTransition } from "react"
import { usePathname, useRouter } from "next/navigation"
import type { Scope } from "@bodash/core"
import { toast } from "@bodash/ui/components/sonner"
import { addTemplateView, undoAddView } from "@/app/actions"

const cardsNote = (n: number) => (n === 0 ? "No card was put on the dashboard." : n === 1 ? "Its card is on the dashboard." : `${n} of its cards are on the dashboard.`)

/**
 * Adds a suggested view (template), confirms with a toast (says how many cards
 * are on the dashboard) and offers Undo. `open` navigates to the new view afterwards.
 * Used by the "Add to dashboard" dialog.
 */
export function useAddView(templateId: string, open?: boolean) {
  const [pending, startTransition] = useTransition()
  const router = useRouter()
  const pathname = usePathname()

  const add = (opts: { scope?: Scope; cards?: string[] } = {}, onDone?: () => void) =>
    startTransition(async () => {
      const added = await addTemplateView(templateId, opts)
      onDone?.()
      if (open) router.push(`/views/${added.viewId}`)
      toast.success(added.created ? `Added “${added.title}”` : `“${added.title}” is already added for these repositories`, {
        duration: 15_000,
        description: cardsNote(added.pinnedCards),
        action: added.created
          ? {
              label: "Undo",
              onClick: async () => {
                await undoAddView(added.viewId)
                // The view page would be gone — back to the suggestion's preview.
                if (open || pathname === `/views/${added.viewId}`) router.replace(`/views/${templateId}`)
                toast(`Removed “${added.title}”`)
              },
            }
          : undefined,
      })
    })

  return { add, pending }
}
