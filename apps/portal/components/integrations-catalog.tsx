import Link from "next/link"
import { ArrowDown, ArrowRight, Hammer, LayoutGrid } from "lucide-react"
import { Button } from "@bodash/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { BuildAnyConnector } from "@/components/build-any-connector"
import { PageHeader } from "@/components/page-header"
import { RepoSources } from "@/components/repo-identity"
import { Capabilities } from "@/components/capabilities"
import { DismissButton, HiddenSuggestions } from "@/components/dismiss-button"
import { ConfidenceBadge, ConnectorStatusBadge } from "@/components/status-badge"
import { getBrowseCatalog, type BrowseIntegration } from "@/lib/browse"

export type CatalogMode = "relevant" | "all"

/** Where the matching views page lives for each mode. */
const viewsHref = (mode: CatalogMode) => (mode === "all" ? "/templates/views" : "/views")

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
      <Button asChild size="sm">
        <Link href={`/prompts/build-connector?id=${encodeURIComponent(i.id)}`}>
          <Hammer data-icon="inline-start" /> Build connector
        </Link>
      </Button>
    )
  return <span className="text-xs text-muted-foreground">Ask your AI agent to propose a connector</span>
}

function IntegrationTile({ i, mode }: { i: BrowseIntegration; mode: CatalogMode }) {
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
          <Link href={`${viewsHref(mode)}#${i.id}`} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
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

function Section({ title, hint, items, mode }: { title: string; hint: string; items: BrowseIntegration[]; mode: CatalogMode }) {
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
        {items.map((i) => <IntegrationTile key={i.id} i={i} mode={mode} />)}
      </div>
    </section>
  )
}

/**
 * `relevant` (Integrations): what is connected or suggested by your repositories.
 * `all` (Library › Browse integrations): every integration the Portal knows.
 */
export async function IntegrationsCatalog({ mode }: { mode: CatalogMode }) {
  const { matched: all, others, scanned } = await getBrowseCatalog()
  const matched = all.filter((i) => !i.dismissed)
  const hidden = all.filter((i) => i.dismissed).map((i) => ({ id: i.id, name: i.name }))
  const connected = [...matched, ...others].filter((i) => i.status === "connected")
  const suggested = matched.filter((i) => i.status !== "connected")
  return (
    <>
      <PageHeader
        title={mode === "all" ? "Browse integrations" : "Integrations"}
        description={
          mode === "all"
            ? "Every integration BoDash can connect to. Connecting one creates a Connection (credentials + capabilities) shared by all repositories. Anything missing can be built by your AI agent."
            : "Integrations you have connected and the ones your repositories suggest."
        }
        actions={
          <>
            <Button asChild size="sm" variant="outline">
              <Link href={viewsHref(mode)}>{mode === "all" ? "Browse views" : "Views"}</Link>
            </Button>
            {mode === "relevant" && (
              <Button asChild size="sm" variant="ghost">
                <Link href="/templates/integrations">All integrations</Link>
              </Button>
            )}
          </>
        }
      />
      <div className="max-w-6xl space-y-8 p-6">
        {!scanned && (
          <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
            No repository scanned yet — <Link className="underline" href="/repositories/add">add a repository</Link> to see which integrations match.
          </p>
        )}
        {mode === "all" ? (
          <>
            <a
              href="#build-connector"
              className="flex items-center gap-2 rounded-lg border border-warning/50 bg-warning/5 px-4 py-2.5 text-sm transition-colors hover:bg-warning/10"
            >
              <Hammer className="size-4 text-muted-foreground" />
              <span>
                Can&apos;t find your service? <span className="font-medium">Build it with your AI agent</span>
              </span>
              <ArrowDown className="ml-auto size-4 text-muted-foreground" />
            </a>
            <Section mode={mode} title="Connected" hint="Credentials saved." items={[...matched, ...others].filter((i) => i.status === "connected")} />
            <Section mode={mode} title="Available" hint="Ready to connect — enter credentials and it serves every repository." items={[...matched, ...others].filter((i) => i.status !== "connected" && i.connector)} />
            <Section mode={mode} title="Proposed by scans" hint="Found in your repositories, but BoDash has no connector yet — your AI agent can build it." items={matched.filter((i) => !i.connector)} />
            <BuildAnyConnector />
          </>
        ) : (
          <>
            <Section mode={mode} title="Connected" hint="Credentials saved — one connection serves every repository." items={connected} />
            <Section mode={mode} title="Suggested" hint="Found in your repositories, not connected yet — or a new connector was proposed." items={suggested} />
            {!connected.length && !suggested.length && scanned && (
              <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
                Nothing connected or suggested yet — <Link className="underline" href="/templates/integrations">browse all integrations</Link>.
              </p>
            )}
          </>
        )}
        <HiddenSuggestions kind="integrations" items={hidden} />
      </div>
    </>
  )
}
