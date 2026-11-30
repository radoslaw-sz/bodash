import Link from "next/link"
import { notFound } from "next/navigation"
import { Check, Eye, LayoutDashboard } from "lucide-react"
import { ViewSpecSchema } from "@bodash/core"
import { Button } from "@bodash/ui/components/button"
import { pinCard } from "@/app/actions"
import { AddViewDialog } from "@/components/add-view-dialog"
import { PageHeader } from "@/components/page-header"
import { RemoveViewButton } from "@/components/remove-view-button"
import { ScopePicker } from "@/components/scope-picker"
import { ViewCard } from "@/components/view-card"
import { ViewRequirements } from "@/components/view-requirements"
import { ViewWidgets } from "@/components/view-widgets"
import { addViewOptions, findTemplate, getCatalog, getDashboard, getView, listViews, resolveViewCards, resolveWidgets, scopeDimensions, templateIdOf, templateInstances, viewRequirements } from "@/lib/gateway"

/**
 * One page per view, whether it is on the dashboard or only suggested (a template).
 * Each widget reads from its own scope (`source.scope`) or the view's
 * default scope. A template preview is pure sample data (no repositories) and
 * is added for all repositories; narrow them on the view once added.
 */
export default async function ViewPage(props: PageProps<"/views/[id]">) {
  const { id } = await props.params

  const saved = await getView(id)
  const templateId = saved ? templateIdOf(saved) : id
  const template = templateId ? findTemplate(templateId) : undefined
  const view = saved ?? (template && ViewSpecSchema.parse(template))
  if (!view) notFound()

  const scope = saved ? view.scope : undefined
  const [catalog, views, dashboard] = await Promise.all([getCatalog(), listViews(), getDashboard()])
  const pinnedCards = new Set(saved ? dashboard.items.filter((i) => i.viewId === view.id).map((i) => i.cardId) : [])
  const pinned = pinnedCards.size > 0
  // A preview (template not on the dashboard yet) is mock data only — no repositories involved; live data once added.
  const [resolved, cards, dimensions] = await Promise.all([
    resolveWidgets(view, { scope, catalog, sample: !saved }),
    resolveViewCards(view, { catalog, sample: !saved }),
    saved ? scopeDimensions(view, view.scope) : [],
  ])
  // Template preview that is already on the dashboard → offer to open it.
  const instances = !saved && template ? templateInstances(template.id, views) : []
  const existing = instances[0]
  const addOptions = !saved && template ? await addViewOptions(template.id) : undefined

  return (
    <>
      <PageHeader
        title={view.title}
        description={view.description}
        actions={
          saved ? (
            <>
              {/* Cards are pinned one by one below (or removed on the dashboard with X); removing the view removes its cards too. */}
              {!pinned && (
                <form action={pinCard}>
                  <input type="hidden" name="viewId" value={view.id} />
                  <Button size="sm" variant="outline" title="Put this view's main card on the dashboard">
                    <LayoutDashboard data-icon="inline-start" /> Add card to dashboard
                  </Button>
                </form>
              )}
              {/* A template view stays viewable after removal; an AI/user view is gone, so leave its page. */}
              <RemoveViewButton viewId={view.id} title={view.title} reAddable={!!template} pinned={!!pinned} redirectTo={template ? `/views/${template.id}` : "/"} />
            </>
          ) : (
            <>
              {addOptions && (
                <AddViewDialog
                  templateId={view.id}
                  title={view.title}
                  dimensions={addOptions.dimensions}
                  cards={addOptions.cards}
                  instances={instances.map((v) => ({ id: v.id, scope: v.scope }))}
                  open
                />
              )}
              {existing && (
                <Button asChild size="sm" variant="outline">
                  <Link href={`/views/${existing.id}`}><Check data-icon="inline-start" /> Added — open</Link>
                </Button>
              )}
            </>
          )
        }
      />
      <div className="space-y-4 p-6">
        {saved ? (
          <ScopePicker viewId={view.id} dimensions={dimensions} scope={scope} />
        ) : (
          <p className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
            <Eye className="size-4" /> Preview with sample data — add it to your dashboard, then pick its repositories to see live data from your connections.
          </p>
        )}
        {saved && <ViewRequirements requirements={viewRequirements(view, catalog)} />}
        <ViewWidgets resolved={resolved} />
        <section id="cards" className="scroll-mt-6 space-y-3 pt-4">
          <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b pb-2">
            <h2 className="font-medium">Dashboard cards</h2>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {saved ? `${pinnedCards.size} of ${cards.length} pinned` : `${cards.length} ${cards.length === 1 ? "card" : "cards"}`}
            </span>
          </header>
          <p className="text-sm text-muted-foreground">
            {saved
              ? "Short versions of this view. Pin any of them to the dashboard and arrange them there."
              : "Short versions of this view. “Add to dashboard” lets you pick which of them to pin (the main card is preselected) and the repositories."}{" "}
            To add or change cards, ask your AI agent, e.g. <em>“add a card with failing runs to {view.title}”</em>.
          </p>
          <div className="grid gap-4 lg:grid-cols-12">
            {cards.map((c) => (
              <div
                key={c.card.id}
                className="lg:col-span-(--span)"
                style={{ "--span": c.card.size.w, height: c.card.size.h * 80 + (c.card.size.h - 1) * 16 } as React.CSSProperties}
              >
                <ViewCard card={c} mode={saved ? "manage" : "preview"} pinned={pinnedCards.has(c.card.id)} />
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  )
}
