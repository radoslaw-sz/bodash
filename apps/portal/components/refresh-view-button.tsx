"use client"

import { useTransition } from "react"
import { RotateCw } from "lucide-react"
import { Button } from "@bodash/ui/components/button"
import { cn } from "@bodash/ui/lib/utils"
import { refreshView } from "@/app/actions"

/** Drops the view's cached data and renders it again with freshly fetched data. */
export function RefreshViewButton({ viewId }: { viewId: string }) {
  const [pending, start] = useTransition()
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => start(() => refreshView(viewId))} title="Fetch the data again now">
      <RotateCw data-icon="inline-start" className={cn(pending && "animate-spin")} />
      Refresh
    </Button>
  )
}
