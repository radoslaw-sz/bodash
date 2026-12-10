import Link from "next/link"
import { notFound } from "next/navigation"
import { Check, Eye, LayoutGrid, PanelsTopLeft } from "lucide-react"
import { ViewSpecSchema } from "@bodash/core"
import { BREAK_GLASS_ID } from "@bodash/core/server"
import { Button } from "@bodash/ui/components/button"
import { AddViewDialog } from "@/components/add-view-dialog"
import { PageHeader } from "@/components/page-header"
import { RefreshViewButton } from "@/components/refresh-view-button"
import { RemoveViewButton } from "@/components/remove-view-button"
import { ScopePicker } from "@/components/scope-picker"
import { ViewCard } from "@/components/view-card"
import { ViewRequirements } from "@/components/view-requirements"
import { ViewWidgets } from "@/components/view-widgets"
import { getUserStore } from "@/lib/auth"
import { canEdit } from "@/lib/permissions"
import { addViewOptions, findTemplate, store, getCatalog, getDashboard, getView, listViews, resolveViewCards, resolveWidgets, scopeDimensions, templateIdOf, templateInstances, viewRequirements } from "@/lib/gateway"

/**
 * One page per view, whether it is on the dashboard or only suggested (a template).
 * Each widget reads from its own scope (`source.scope`) or the view's
 * default scope. A template preview is pure sample data (no repositories) and
 * is added for all repositories; narrow them on the view once added.
 * Two tabs (`?tab=`): the full view and its dashboard cards.
 */
export default async function ViewPage(props: PageProps<"/views/[id]">) {
  const [{ id }, { tab: rawTab }] = await Promise.all([props.params, props.searchParams])
  const tab = rawTab === "cards" ? "cards" : "view"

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
    tab === "view" ? resolveWidgets(view, { scope, catalog, sample: !saved }) : [],
    resolveViewCards(view, { catalog, sample: !saved }),
    saved ? scopeDimensions(view, view.scope) : [],
  ])
  // Views made from the same template: a preview offers to open one; both offer to add it again with another scope.
  const instances = template ? templateInstances(template.id, views) : []
  const existing = !saved ? instances[0] : undefined
  const addOptions = template ? await addViewOptions(template.id) : undefined
  const editable = await canEdit()
  const credit = saved ? await authorship(view.id) : undefined

  return (
    <>
      <PageHeader
        title={view.title}
        description={[view.description, credit].filter(Boolean).join(" · ") || undefined}
        actions={
          saved ? (
            <>
              {/* Cards are pinned one by one on the "Dashboard cards" tab (or removed on the dashboard with X); removing the view removes its cards too. */}
              {template && addOptions && editable && (
                <AddViewDialog
                  templateId={template.id}
                  title={view.title}
                  dimensions={addOptions.dimensions}
                  cards={addOptions.cards}
                  instances={instances.map((v) => ({ id: v.id, scope: v.scope }))}
                  open
                />
              )}
              <RefreshViewButton viewId={view.id} />
              {/* A template view stays viewable after removal; an AI/user view is gone, so leave its page. */}
              {editable && <RemoveViewButton viewId={view.id} title={view.title} reAddable={!!template} pinned={!!pinned} redirectTo={template ? `/views/${template.id}` : "/"} />}
            </>
          ) : (
            <>
              {addOptions && editable && (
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
      <nav aria-label="View sections" className="px-6 pt-4">
        <div className="inline-flex rounded-lg bg-muted p-1">
          {[
            { id: "view", label: "View", icon: PanelsTopLeft, count: undefined },
            {
              id: "cards",
              label: "Dashboard cards",
              icon: LayoutGrid,
              count: saved ? `${pinnedCards.size}/${cards.length} pinned` : `${cards.length}`,
            },
          ].map(({ id: tabId, label, icon: Icon, count }) => (
            <Link
              key={tabId}
              href={tabId === "view" ? `/views/${id}` : `/views/${id}?tab=${tabId}`}
              aria-current={tab === tabId ? "page" : undefined}
              title={tabId === "cards" ? `${cards.length} ${cards.length === 1 ? "card" : "cards"} available` : undefined}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm"
            >
              <Icon className="size-4" /> {label}
              {count && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
            </Link>
          ))}
        </div>
      </nav>
      <div className="space-y-4 p-6">
        {saved && editable ? (
          <ScopePicker viewId={view.id} dimensions={dimensions} scope={scope} />
        ) : saved ? null : (
          <p className="flex items-center gap-2 bg-muted px-4 py-3 text-sm">
            <Eye className="size-4 shrink-0 text-muted-foreground" /> A preview with sample data. Add it to your dashboard and pick its repositories to see your own.
          </p>
        )}
        {tab === "view" ? (
          <>
            {saved && <ViewRequirements requirements={viewRequirements(view, catalog)} />}
            <ViewWidgets resolved={resolved} viewId={saved ? view.id : undefined} />
          </>
        ) : (
          <section id="cards" className="space-y-3">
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
        )}
      </div>
    </>
  )
}

/** "Created by Jane · edited by Ola" where the store keeps authors (Postgres) and the people are known; otherwise nothing. */
async function authorship(viewId: string): Promise<string | undefined> {
  const [authors, members] = await Promise.all([store.views.authors(), getUserStore()?.list()])
  const a = authors[viewId]
  if (!a) return undefined
  const names = new Map((members ?? []).map((m) => [m.id, m.name]))
  const name = (id: string | null) => (id ? (id === BREAK_GLASS_ID ? "the instance owner" : (names.get(id) ?? "a removed user")) : undefined)
  const created = name(a.createdBy)
  const edited = name(a.updatedBy)
  if (!created && !edited) return undefined
  return [created && `created by ${created}`, edited && edited !== created && `edited by ${edited}`].filter(Boolean).join(" · ")
}
