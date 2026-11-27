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
import { getBrowseCatalog, type BrowseViewGroup, type TemplateRow } from "@/lib/browse"

export const metadata = { title: "Browse views" }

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

export default async function BrowseViews() {
  const { viewGroups: all } = await getBrowseCatalog()
  const hidden = all.flatMap((g) => g.views.filter((v) => v.dismissed)).map((v) => ({ id: v.template.id, name: v.template.title }))
  const viewGroups = all.map((g) => ({ ...g, views: g.views.filter((v) => !v.dismissed) })).filter((g) => g.views.length)
  const matched = viewGroups.filter((g) => g.integration.confidence)
  const others = viewGroups.filter((g) => !g.integration.confidence)
  return (
    <>
      <PageHeader
        title="Browse views"
        description="Suggested views grouped by integration, best matches for your repositories first. Preview any of them — sample data until its integration is connected — and add it to your dashboard for a repository."
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/integrations">Browse integrations</Link>
          </Button>
        }
      />
      <div className="max-w-6xl space-y-10 p-6">
        {matched.map((g) => <Group key={g.integration.id} group={g} />)}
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
          Need something else? Ask Claude Code: <em>"Suggest views for this project"</em> (prompt{" "}
          <Link className="underline" href="/api/prompts/suggest-views">suggest-views</Link>).
        </p>
      </div>
    </>
  )
}
