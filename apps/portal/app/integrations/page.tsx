import Link from "next/link"
import { ArrowRight, Hammer, LayoutGrid } from "lucide-react"
import { Button } from "@devportal/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@devportal/ui/components/card"
import { PageHeader } from "@/components/page-header"
import { RepoSources } from "@/components/repo-identity"
import { Capabilities } from "@/components/capabilities"
import { DismissButton, HiddenSuggestions } from "@/components/dismiss-button"
import { ConfidenceBadge, ConnectorStatusBadge } from "@/components/status-badge"
import { getBrowseCatalog, type BrowseIntegration } from "@/lib/browse"

export const metadata = { title: "Browse integrations" }

function IntegrationAction({ i }: { i: BrowseIntegration }) {
  if (i.connector)
    return (
      <Button asChild size="sm" variant={i.status === "connected" ? "outline" : "default"}>
        <Link href={`/connectors#${i.id}`}>
          {i.status === "connected" ? "Manage" : "Connect"} <ArrowRight data-icon="inline-end" />
        </Link>
      </Button>
    )
  if (i.proposal)
    return (
      <Button asChild size="sm" variant="outline">
        <Link href={`/api/prompts/build-connector?id=${encodeURIComponent(i.id)}`}>
          <Hammer data-icon="inline-start" /> Build connector
        </Link>
      </Button>
    )
  return <span className="text-xs text-muted-foreground">Ask Claude Code to propose a connector</span>
}

function IntegrationTile({ i }: { i: BrowseIntegration }) {
  const views = i.connector?.templates.length ?? 0
  return (
    <Card id={i.id} size="sm" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-start justify-between gap-2">
          {i.name}
          <span className="flex flex-wrap items-center justify-end gap-1.5">
            {i.confidence && <ConfidenceBadge confidence={i.confidence} />}
            <ConnectorStatusBadge status={i.status} />
          </span>
        </CardTitle>
        <CardDescription className="space-y-2">
          {i.category && <span className="block text-xs tracking-wide uppercase">{i.category}</span>}
          {i.description && <span className="block">{i.description}</span>}
          {i.connector && <Capabilities caps={i.connector.capabilities} />}
          {i.sources.length > 0 && <RepoSources repos={i.sources} />}
        </CardDescription>
      </CardHeader>
      <CardContent className="mt-auto flex items-center justify-between gap-3">
        {views > 0 ? (
          <Link href={`/views#${i.id}`} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <LayoutGrid className="size-3.5" />
            {views} {views === 1 ? "view" : "views"}
          </Link>
        ) : (
          <span />
        )}
        <span className="flex items-center gap-1">
          {i.confidence && i.status !== "connected" && <DismissButton kind="integrations" id={i.id} />}
          <IntegrationAction i={i} />
        </span>
      </CardContent>
    </Card>
  )
}

function Section({ title, hint, items }: { title: string; hint: string; items: BrowseIntegration[] }) {
  if (!items.length) return null
  return (
    <section className="space-y-3">
      <div>
        <h2 className="flex items-baseline gap-2 text-sm font-medium">
          {title}
          <span className="font-mono text-xs text-muted-foreground tabular-nums">{items.length}</span>
        </h2>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((i) => <IntegrationTile key={i.id} i={i} />)}
      </div>
    </section>
  )
}

export default async function BrowseIntegrations() {
  const { matched: all, others, scanned } = await getBrowseCatalog()
  const matched = all.filter((i) => !i.dismissed)
  const hidden = all.filter((i) => i.dismissed).map((i) => ({ id: i.id, name: i.name }))
  return (
    <>
      <PageHeader
        title="Browse integrations"
        description="Every integration the Portal knows, best matches for your repositories first. Connecting one creates a Connection (credentials + capabilities) shared by all repositories."
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/views">Browse views</Link>
          </Button>
        }
      />
      <div className="max-w-6xl space-y-8 p-6">
        {!scanned && (
          <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
            No repository scanned yet — <Link className="underline" href="/repositories/add">add a repository</Link> to see which integrations match.
          </p>
        )}
        <Section title="Matches your repositories" hint="Found by repository scans — connected first, then by confidence." items={matched} />
        <Section title="More integrations" hint="Available in the Portal, not found in any scanned repository." items={others} />
        <HiddenSuggestions kind="integrations" items={hidden} />
      </div>
    </>
  )
}
