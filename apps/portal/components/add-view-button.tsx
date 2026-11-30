"use client"

import { useTransition } from "react"
import { usePathname, useRouter } from "next/navigation"
import { Plus } from "lucide-react"
import { Button } from "@bodash/ui/components/button"
import { toast } from "@bodash/ui/components/sonner"
import { addTemplateView, undoAddView } from "@/app/actions"

/**
 * "Add to dashboard" for a suggested view (template): adds it for all repositories,
 * confirms with a toast (mentions the card when one was pinned) and offers Undo.
 * `open` navigates to the new view afterwards.
 */
export function AddViewButton({ templateId, open }: { templateId: string; open?: boolean }) {
  const [pending, startTransition] = useTransition()
  const router = useRouter()
  const pathname = usePathname()

  const add = () =>
    startTransition(async () => {
      const added = await addTemplateView(templateId)
      if (open) router.push(`/views/${added.viewId}`)
      toast.success(added.created ? `Added “${added.title}”` : `“${added.title}” is already added`, {
        duration: 15_000,
        description: added.pinned ? "Its card was added to the dashboard too." : undefined,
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

  return (
    <Button size="sm" onClick={add} disabled={pending}>
      <Plus data-icon="inline-start" /> {pending ? "Adding…" : "Add to dashboard"}
    </Button>
  )
}
