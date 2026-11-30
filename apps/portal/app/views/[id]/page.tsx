import Link from "next/link"
import { notFound } from "next/navigation"
import { Check, Eye, LayoutDashboard } from "lucide-react"
import { ViewSpecSchema } from "@bodash/core"
import { Button } from "@bodash/ui/components/button"
import { pinView } from "@/app/actions"
import { AddViewButton } from "@/components/add-view-button"
import { PageHeader } from "@/components/page-header"
import { RemoveViewButton } from "@/components/remove-view-button"
import { ScopePicker } from "@/components/scope-picker"
import { ViewRequirements } from "@/components/view-requirements"
import { ViewWidgets } from "@/components/view-widgets"
import { findTemplate, getCatalog, getDashboard, getView, listRepositories, listViews, resolveWidgets, templateIdOf, templateInstances, viewRequirements } from "@/lib/gateway"

/**
 * One page per view, whether it is on the dashboard or only suggested (a template).
 * Each widget reads from its own repositories (`source.repos`) or the view's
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

  const scope = saved ? view.scope?.repos : undefined
  const [catalog, views, dashboard] = await Promise.all([getCatalog(), listViews(), getDashboard()])
  const pinned = saved && dashboard.items.some((i) => i.viewId === view.id)
  // A preview (template not on the dashboard yet) is mock data only — no repositories involved; live data once added.
  const [resolved, repos] = await Promise.all([resolveWidgets(view, { scope, catalog, sample: !saved }), saved ? listRepositories() : []])
  // Template preview that is already on the dashboard → offer to open it.
  const existing = !saved && template ? templateInstances(template.id, views)[0] : undefined

  return (
    <>
      <PageHeader
        title={view.title}
        description={view.description}
        actions={
          saved ? (
            <>
              {/* A card alone is removed on the dashboard (X); removing the view removes its card too. */}
              {!pinned && (
                <form action={pinView}>
                  <input type="hidden" name="viewId" value={view.id} />
                  <Button size="sm" variant="outline" title="Put this view's short version on the dashboard">
                    <LayoutDashboard data-icon="inline-start" /> Add card to dashboard
                  </Button>
                </form>
              )}
              {/* A template view stays viewable after removal; an AI/user view is gone, so leave its page. */}
              <RemoveViewButton viewId={view.id} title={view.title} reAddable={!!template} pinned={!!pinned} redirectTo={template ? `/views/${template.id}` : "/"} />
            </>
          ) : existing ? (
            <Button asChild size="sm" variant="outline">
              <Link href={`/views/${existing.id}`}><Check data-icon="inline-start" /> Added — open</Link>
            </Button>
          ) : (
            <AddViewButton templateId={view.id} open />
          )
        }
      />
      <div className="space-y-4 p-6">
        {saved ? (
          <ScopePicker viewId={view.id} repos={repos} scope={scope} />
        ) : (
          <p className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
            <Eye className="size-4" /> Preview with sample data — add it to your dashboard, then pick its repositories to see live data from your connections.
          </p>
        )}
        {saved && <ViewRequirements requirements={viewRequirements(view, catalog)} />}
        <ViewWidgets resolved={resolved} />
      </div>
    </>
  )
}
