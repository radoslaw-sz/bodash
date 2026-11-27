import Link from "next/link"
import { Check } from "lucide-react"
import type { ViewSpecInput } from "@devportal/core"
import { Badge } from "@devportal/ui/components/badge"
import { Button } from "@devportal/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@devportal/ui/components/card"
import { cn } from "@devportal/ui/lib/utils"
import { PageHeader } from "@/components/page-header"
import { TemplateActions } from "@/components/template-actions"
import { RequirementChips } from "@/components/view-requirements"
import { RepoSources } from "@/components/repo-identity"
import { ConfidenceBadge, ConnectorStatusBadge } from "@/components/status-badge"
import { HiddenSuggestions } from "@/components/dismiss-button"
import type { CatalogMode } from "@/components/integrations-catalog"
import { getBrowseCatalog, type BrowseViewGroup, type TemplateRow } from "@/lib/browse"
import { listViews } from "@/lib/gateway"


/** Wireframe of the view's 12-column grid: stat cards short, lists tall. */
function LayoutPreview({ template }: { template: ViewSpecInput }) {
  return (
    <div className="grid grid-cols-12 gap-1 rounded-md border bg-muted/40 p-1.5" aria-hidden>
      {template.widgets.map((w) => {
        const span = w.layout?.w ?? 6
        return (
          <div
            key={w.id}
            style={{ gridColumn: `span ${span} / span ${span}` }}
            className={cn("rounded-sm bg-foreground/10", w.block === "stat-card" ? "h-3" : "h-7")}
          />
        )
      })}
    </div>
  )
}

function ViewTile({ template, repos, instances, requires }: TemplateRow) {
  const blocks = [...new Set(template.widgets.map((w) => w.block))]
  const added = Object.keys(instances).length > 0
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-start justify-between gap-2">
          {template.title}
          {added && (
            <Badge variant="outline" className="gap-1 border-transparent bg-success/10 text-success">
              <Check data-icon="inline-start" /> added
            </Badge>
          )}
        </CardTitle>
        {template.description && <CardDescription>{template.description}</CardDescription>}
      </CardHeader>
      <CardContent className="mt-auto space-y-3">
        <LayoutPreview template={template} />
        <div className="flex flex-wrap gap-1">
          {blocks.map((b) => (
            <Badge key={b} variant="outline" className="font-mono text-[10px] font-normal text-muted-foreground">{b}</Badge>
          ))}
        </div>
        <RequirementChips requirements={requires} />
        <div className="flex justify-end">
          <TemplateActions templateId={template.id} title={template.title} repos={repos} instances={instances} dismissible />
        </div>
      </CardContent>
    </Card>
  )
}

function Group({ group: { integration: i, views } }: { group: BrowseViewGroup }) {
  return (
    <section id={i.id} className="scroll-mt-6 space-y-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b pb-2">
        <h2 className="font-medium">{i.name}</h2>
        <span className="font-mono text-xs text-muted-foreground tabular-nums">{views.length} {views.length === 1 ? "view" : "views"}</span>
        <span className="flex flex-wrap items-center gap-1.5">
          {i.confidence && <ConfidenceBadge confidence={i.confidence} />}
          <ConnectorStatusBadge status={i.status} />
        </span>
        <span className="ml-auto">{i.sources.length > 0 && <RepoSources repos={i.sources} />}</span>
      </header>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {views.map((v) => <ViewTile key={v.template.id} {...v} />)}
      </div>
    </section>
  )
}

/**
 * `relevant` (Views): views on the dashboard + templates suggested by your
 * repositories or connected integrations. `all` (Templates › Browse views):
 * every template, grouped by integration.
 */
export async function ViewsCatalog({ mode }: { mode: CatalogMode }) {
  const [{ viewGroups: all }, saved] = await Promise.all([getBrowseCatalog(), listViews()])
  const hidden = all.flatMap((g) => g.views.filter((v) => v.dismissed)).map((v) => ({ id: v.template.id, name: v.template.title }))
  // Suggestions (relevant mode) leave out templates already on the dashboard — those are listed above.
  const viewGroups = all
    .map((g) => ({ ...g, views: g.views.filter((v) => !v.dismissed && (mode === "all" || !v.instances.length)) }))
    .filter((g) => g.views.length)
  const isRelevant = (g: BrowseViewGroup) => !!g.integration.confidence || g.integration.status === "connected"
  const matched = viewGroups.filter(isRelevant)
  const others = mode === "all" ? viewGroups.filter((g) => !isRelevant(g)) : []
  return (
    <>
      <PageHeader
        title={mode === "all" ? "Browse views" : "Views"}
        description={
          mode === "all"
            ? "Every view template the Portal has, grouped by integration — best matches for your repositories first. Preview any of them (sample data until its integration is connected) and add it to your dashboard."
            : "Views on your dashboard and the ones suggested for your repositories and connected integrations."
        }
        actions={
          <>
            <Button asChild size="sm" variant="outline">
              <Link href={mode === "all" ? "/templates/integrations" : "/integrations"}>{mode === "all" ? "Browse integrations" : "Integrations"}</Link>
            </Button>
            {mode === "relevant" && (
              <Button asChild size="sm" variant="ghost">
                <Link href="/templates/views">All views</Link>
              </Button>
            )}
          </>
        }
      />
      <div className="max-w-6xl space-y-10 p-6">
        {mode === "relevant" && (
          <section className="space-y-3">
            <h2 className="flex items-baseline gap-2 border-b pb-2 font-medium">
              On your dashboard
              <span className="font-mono text-xs text-muted-foreground tabular-nums">{saved.length}</span>
            </h2>
            {saved.length ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {saved.map((v) => (
                  <Link key={v.id} href={`/views/${v.id}`} className="rounded-xl border bg-card p-3 transition-colors hover:bg-muted/40">
                    <div className="text-sm font-medium">{v.title}</div>
                    <div className="text-xs text-muted-foreground">{v.description ?? `${v.widgets.length} widgets`}</div>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Empty — add one of the suggestions below.</p>
            )}
          </section>
        )}
        {mode === "relevant" && matched.length > 0 && (
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Suggested</p>
        )}
        {matched.map((g) => <Group key={g.integration.id} group={g} />)}
        {mode === "relevant" && !matched.length && (
          <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
            No suggestions yet — <Link className="underline" href="/repositories/add">add a repository</Link> or{" "}
            <Link className="underline" href="/templates/views">browse all views</Link>.
          </p>
        )}
        {others.length > 0 && (
          <div className="space-y-10">
            {matched.length > 0 && (
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Not found in your repositories</p>
            )}
            {others.map((g) => <Group key={g.integration.id} group={g} />)}
          </div>
        )}
        <HiddenSuggestions kind="views" items={hidden} />
        <p className="text-sm text-muted-foreground">
          Need something else? Ask your AI agent: <em>"Suggest views for this project"</em> (prompt{" "}
          <Link className="underline" href="/api/prompts/suggest-views">suggest-views</Link>).
        </p>
      </div>
    </>
  )
}
