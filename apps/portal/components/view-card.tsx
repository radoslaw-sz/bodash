import Link from "next/link"
import { EyeOff, GripVertical, Maximize2, Pin, PinOff, TriangleAlert, X } from "lucide-react"
import { Button } from "@bodash/ui/components/button"
import { Card } from "@bodash/ui/components/card"
import { WidgetFrame } from "@bodash/ui-blocks"
import { pinCard, unpinCard } from "@/app/actions"
import { Freshness, freshnessOf } from "@/components/freshness"
import type { ResolvedCard } from "@/lib/gateway"
import { blocks } from "@/lib/plugins"
import { canEdit } from "@/lib/permissions"
import { sandboxEnv } from "@/lib/sandbox"

/**
 * One card (short version) of a view.
 * - `dashboard`: on the main grid — drag handle, link to the full view, "remove card".
 * - `manage`: on the view page — the card's label and a pin / unpin toggle.
 * - `preview`: on a template preview — no actions.
 * Content scrolls inside when the card is made small.
 */
export async function ViewCard({
  card: { view, card, widgets },
  mode = "dashboard",
  pinned,
}: {
  card: ResolvedCard
  mode?: "dashboard" | "manage" | "preview"
  /** `manage` only: the card is on the dashboard. */
  pinned?: boolean
}) {
  const editable = await canEdit()
  const shown = widgets.filter((r) => !r.missing?.length)
  const sample = shown.some((r) => r.mode === "mock")
  const repos = new Set(shown.flatMap((r) => r.repos?.map((x) => x.name) ?? []))
  const warnings = [...new Set(shown.flatMap((r) => r.warnings?.map((w) => w.message) ?? []))]
  // On the dashboard a named card leads with its own title; its view is named in the footer.
  const label = mode === "dashboard" ? (card.title ?? view.title) : (card.title ?? "Main card")
  const fresh = freshnessOf(shown)
  // Footer line. On the dashboard a banner above the grid says which cards show sample data.
  const meta = [
    ...(sample && mode !== "dashboard" ? ["Sample data"] : []),
    ...(mode === "dashboard" && card.title ? [view.title] : []),
    ...(repos.size === 1 ? [...repos] : repos.size > 1 ? [`${repos.size} repositories`] : []),
  ]
  return (
    <Card className="@container h-full gap-0 py-0">
      <div className="flex items-center gap-1.5 border-b px-3 py-2">
        {mode === "dashboard" && editable && (
          <span className="card-drag flex cursor-grab items-center text-muted-foreground active:cursor-grabbing" aria-label="Drag to move" title="Drag to move">
            <GripVertical className="size-4" />
          </span>
        )}
        <h2 className="min-w-0 flex-1 truncate text-sm">
          {mode === "dashboard" ? (
            <Link href={`/views/${view.id}`} className="truncate font-semibold hover:underline">{label}</Link>
          ) : (
            <span className="truncate font-semibold">{label}</span>
          )}
        </h2>
        {warnings.length > 0 && (
          <span className="shrink-0" title={warnings.join("\n")} aria-label={warnings.join("; ")}>
            <TriangleAlert className="size-3.5 text-warning" />
          </span>
        )}
        {mode === "dashboard" && (
          <>
            <Button asChild size="icon-xs" variant="ghost" title="Open full view">
              <Link href={`/views/${view.id}`} aria-label={`Open ${view.title}`}>
                <Maximize2 />
              </Link>
            </Button>
            {editable && (
              <form action={unpinCard}>
                <input type="hidden" name="viewId" value={view.id} />
                <input type="hidden" name="cardId" value={card.id} />
                <Button type="submit" size="icon-xs" variant="ghost" title="Remove card from dashboard" aria-label={`Remove ${label} card from dashboard`}>
                  <X />
                </Button>
              </form>
            )}
          </>
        )}
        {mode === "manage" && editable && (
          <form action={pinned ? unpinCard : pinCard}>
            <input type="hidden" name="viewId" value={view.id} />
            <input type="hidden" name="cardId" value={card.id} />
            <Button type="submit" size="xs" variant={pinned ? "ghost" : "default"} title={pinned ? "Remove this card from the dashboard" : "Put this card on the dashboard"}>
              {pinned ? <PinOff data-icon="inline-start" /> : <Pin data-icon="inline-start" />}
              {pinned ? "Unpin" : "Pin to dashboard"}
            </Button>
          </form>
        )}
      </div>
      <div className="@container min-h-0 flex-1 overflow-auto p-3">
        <div className="grid grid-cols-12 gap-3">
          {shown.map(({ widget, data, shape, rows, error, needsUpdate, truncated, invalid, fields, inputs }) => (
            <WidgetFrame
              key={widget.id}
              widget={widget}
              block={blocks.get(widget.block)}
              data={data}
              shape={shape}
              rows={rows}
              error={error}
              needsUpdate={needsUpdate}
              truncated={truncated}
              invalid={invalid}
              fields={fields}
              inputs={inputs}
              env={{ viewId: mode === "preview" ? undefined : view.id, sandbox: sandboxEnv() }}
              variant="compact"
            />
          ))}
        </div>
        {shown.length < widgets.length && (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
            <EyeOff className="size-3.5" /> Some widgets are hidden until an integration with the needed capability is connected.
          </p>
        )}
      </div>
      {(meta.length > 0 || fresh.fetchedAt !== undefined) && (
        <div className="flex items-center gap-1.5 border-t px-3 py-1.5 text-xs text-muted-foreground">
          {meta.map((m, i) => (
            <span key={m} className="truncate">
              {i > 0 && "· "}
              {m}
            </span>
          ))}
          {fresh.fetchedAt !== undefined && <>{meta.length > 0 && "·"}<Freshness {...fresh} /></>}
        </div>
      )}
    </Card>
  )
}
