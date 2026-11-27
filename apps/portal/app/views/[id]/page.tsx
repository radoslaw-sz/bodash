import Link from "next/link"
import { notFound } from "next/navigation"
import { Check, Eye, Plus } from "lucide-react"
import { ViewSpecSchema, type RepoScope } from "@devportal/core"
import { Badge } from "@devportal/ui/components/badge"
import { Button } from "@devportal/ui/components/button"
import { addTemplateView, setViewScope } from "@/app/actions"
import { PageHeader } from "@/components/page-header"
import { RemoveViewButton } from "@/components/remove-view-button"
import { ScopeForm } from "@/components/scope"
import { ViewRequirements } from "@/components/view-requirements"
import { ViewWidgets } from "@/components/view-widgets"
import { findTemplate, getCatalog, getView, listRepositories, listViews, resolveWidgets, templateIdOf, templateInstances, viewRequirements } from "@/lib/gateway"

/**
 * One page per view, whether it is on the dashboard or only suggested (a template).
 * Each widget reads from its own repositories (`source.repos`) or the view's
 * default scope; a template is previewed for `?repos=` (all by default).
 */
export default async function ViewPage(props: PageProps<"/views/[id]">) {
  const { id } = await props.params
  const query = await props.searchParams
  const picked = [query.repos ?? []].flat().filter(Boolean)
  const previewScope: RepoScope | undefined = !picked.length || picked.includes("*") ? undefined : picked

  const saved = await getView(id)
  const templateId = saved ? templateIdOf(saved) : id
  const template = templateId ? findTemplate(templateId) : undefined
  const view = saved ?? (template && ViewSpecSchema.parse(template))
  if (!view) notFound()

  const scope = saved ? view.scope?.repos : previewScope
  const [catalog, repos, views] = await Promise.all([getCatalog(), listRepositories(), listViews()])
  // A preview (template not on the dashboard yet) always shows sample data; live data once added.
  const resolved = await resolveWidgets(view, { scope, catalog, sample: !saved })
  const key = JSON.stringify(scope ?? "*")
  // Template preview with a scope that is already on the dashboard → offer to open it.
  const existing = !saved && template ? templateInstances(template.id, views).find((v) => JSON.stringify(v.scope?.repos ?? "*") === key) : undefined

  return (
    <>
      <PageHeader
        title={view.title}
        description={view.description}
        actions={
          saved ? (
            <>
              <Badge variant="outline" className="gap-1 self-center border-transparent bg-success/10 text-success">
                <Check data-icon="inline-start" /> on dashboard
              </Badge>
              {/* A template view stays viewable after removal; an AI/user view is gone, so leave its page. */}
              <RemoveViewButton viewId={view.id} title={view.title} reAddable={!!template} redirectTo={template ? `/views/${template.id}` : "/"} />
            </>
          ) : existing ? (
            <Button asChild size="sm" variant="outline">
              <Link href={`/views/${existing.id}`}><Check data-icon="inline-start" /> On dashboard — open</Link>
            </Button>
          ) : (
            <form action={addTemplateView}>
              <input type="hidden" name="templateId" value={view.id} />
              {(scope === undefined || scope === "*" ? ["*"] : scope).map((r) => <input key={r} type="hidden" name="repos" value={r} />)}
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
          <>
            <p className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
              <Eye className="size-4" /> Preview with sample data — add it to your dashboard to see live data from your connections.
            </p>
            <ScopeForm repos={repos} scope={scope} method="get" submitLabel="Use when adding" />
          </>
        )}
        {saved && <ViewRequirements requirements={viewRequirements(view, catalog)} />}
        <ViewWidgets resolved={resolved} />
      </div>
    </>
  )
}
