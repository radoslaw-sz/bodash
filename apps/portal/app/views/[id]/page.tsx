import Link from "next/link"
import { notFound } from "next/navigation"
import { Check, Eye, LayoutDashboard, Plus, X } from "lucide-react"
import { ViewSpecSchema } from "@bodash/core"
import { Badge } from "@bodash/ui/components/badge"
import { Button } from "@bodash/ui/components/button"
import { addTemplateView, pinView, setViewScope, unpinView } from "@/app/actions"
import { PageHeader } from "@/components/page-header"
import { RemoveViewButton } from "@/components/remove-view-button"
import { ScopeForm } from "@/components/scope"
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
              <Badge variant="outline" className="gap-1 self-center border-transparent bg-success/10 text-success">
                <Check data-icon="inline-start" /> saved
              </Badge>
              <form action={pinned ? unpinView : pinView}>
                <input type="hidden" name="viewId" value={view.id} />
                <Button size="sm" variant="outline" title={pinned ? "Take this view's card off the dashboard" : "Put this view's short version on the dashboard"}>
                  {pinned ? <X data-icon="inline-start" /> : <LayoutDashboard data-icon="inline-start" />}
                  {pinned ? "Remove card" : "Add card to dashboard"}
                </Button>
              </form>
              {/* A template view stays viewable after removal; an AI/user view is gone, so leave its page. */}
              <RemoveViewButton viewId={view.id} title={view.title} reAddable={!!template} redirectTo={template ? `/views/${template.id}` : "/"} />
            </>
          ) : existing ? (
            <Button asChild size="sm" variant="outline">
              <Link href={`/views/${existing.id}`}><Check data-icon="inline-start" /> Added — open</Link>
            </Button>
          ) : (
            <form action={addTemplateView}>
              <input type="hidden" name="templateId" value={view.id} />
              <input type="hidden" name="repos" value="*" />
              <input type="hidden" name="open" value="1" />
              <Button size="sm"><Plus data-icon="inline-start" /> Add to dashboard</Button>
            </form>
          )
        }
      />
      <div className="space-y-4 p-6">
        {saved ? (
          <ScopeForm repos={repos} scope={scope} action={setViewScope} hidden={{ viewId: view.id }} submitLabel="Save" />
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
