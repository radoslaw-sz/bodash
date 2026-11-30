import Link from "next/link"
import { EyeOff, GripVertical, Maximize2, X } from "lucide-react"
import { Badge } from "@bodash/ui/components/badge"
import { Button } from "@bodash/ui/components/button"
import { Card } from "@bodash/ui/components/card"
import { WidgetFrame } from "@bodash/ui-blocks"
import { unpinView } from "@/app/actions"
import type { ResolvedCard } from "@/lib/gateway"
import { blocks } from "@/lib/plugins"

/**
 * A view's card on the main dashboard: its short version (`card.widgets`)
 * with a drag handle, a link to the full view and "remove card".
 * Content scrolls inside when the card is made small.
 */
export function ViewCard({ card: { view, widgets }, draggable = true }: { card: ResolvedCard; draggable?: boolean }) {
  const shown = widgets.filter((r) => !r.missing?.length)
  const sample = shown.some((r) => r.mode === "mock")
  const repos = new Set(shown.flatMap((r) => r.repos?.map((x) => x.name) ?? []))
  return (
    <Card className="@container h-full gap-0 py-0">
      <div className="flex items-center gap-1.5 border-b px-2 py-1.5">
        {draggable && (
          <span className="card-drag flex cursor-grab items-center text-muted-foreground active:cursor-grabbing" aria-label="Drag to move" title="Drag to move">
            <GripVertical className="size-4" />
          </span>
        )}
        <Link href={`/views/${view.id}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">
          {view.title}
        </Link>
        {repos.size > 0 && (
          <span className="hidden shrink-0 font-mono text-[10px] text-muted-foreground @sm:inline" title={[...repos].join(", ")}>
            {repos.size === 1 ? [...repos][0] : `${repos.size} repos`}
          </span>
        )}
        {sample && (
          <Badge variant="outline" className="shrink-0 border-dashed text-[10px] font-normal" title="An integration is not connected yet">
            sample
          </Badge>
        )}
        <Button asChild size="icon-xs" variant="ghost" title="Open full view">
          <Link href={`/views/${view.id}`} aria-label={`Open ${view.title}`}>
            <Maximize2 />
          </Link>
        </Button>
        {draggable && (
          <form action={unpinView}>
            <input type="hidden" name="viewId" value={view.id} />
            <Button type="submit" size="icon-xs" variant="ghost" title="Remove card from dashboard" aria-label={`Remove ${view.title} card from dashboard`}>
              <X />
            </Button>
          </form>
        )}
      </div>
      <div className="@container min-h-0 flex-1 overflow-auto p-3">
        <div className="grid grid-cols-12 gap-3">
          {shown.map(({ widget, data, error }) => (
            <WidgetFrame key={widget.id} widget={widget} block={blocks.get(widget.block)} data={data} error={error} variant="compact" />
          ))}
        </div>
        {shown.length < widgets.length && (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
            <EyeOff className="size-3.5" /> Some widgets are hidden until an integration with the needed capability is connected.
          </p>
        )}
      </div>
    </Card>
  )
}
