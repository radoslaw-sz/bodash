import Link from "next/link"
import { ArrowRight, Bot, FolderGit2, LayoutGrid, Plug, Plus, Terminal } from "lucide-react"
import { Badge } from "@devportal/ui/components/badge"
import { Button } from "@devportal/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@devportal/ui/components/card"
import { LogoMark } from "@devportal/ui/components/logo"
import { Capabilities } from "@/components/capabilities"
import { PageHeader } from "@/components/page-header"
import { RemoveViewButton } from "@/components/remove-view-button"
import { RepoMark, RepoSources } from "@/components/repo-identity"
import { ConnectorStatusBadge } from "@/components/status-badge"
import { RequirementChips } from "@/components/view-requirements"
import { getDiscovery, listRepositories, listTemplates, listViews, templateIdOf, viewRepositories, viewRequirements } from "@/lib/gateway"

const examples = [
  "Scan this repo and set up DevPortal",
  "Show production deployments from Vercel next to CI runs from GitHub",
  "Show open pull requests across all my repositories",
]

function Empty({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border-2 border-dashed border-muted-foreground/20 p-4 text-sm text-muted-foreground">
      {children}
      {action}
    </div>
  )
}

function SummaryCard({ icon, title, count, href, children }: { icon: React.ReactNode; title: string; count: number; href: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {icon}
          <Link href={href} className="hover:underline">{title}</Link>
          <span className="ml-auto font-mono text-2xl font-semibold tabular-nums">{count}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">{children}</CardContent>
    </Card>
  )
}

/**
 * Where onboarding lands: what was scanned, which connections are configured,
 * which views are on the dashboard — each with an empty state that says what to do next.
 */
export default async function Home(props: PageProps<"/">) {
  const { welcome } = await props.searchParams
  const [views, repos, { discovery, catalog }] = await Promise.all([listViews(), listRepositories(), getDiscovery()])
  const connected = catalog.connectors.filter((c) => c.status === "connected")
  const toConnect = discovery.connectors.filter((c) => c.status === "available" && !c.dismissed)
  const proposed = discovery.connectors.filter((c) => c.status === "proposed" && !c.dismissed)
  const suggested = listTemplates().filter((t) => !views.some((v) => templateIdOf(v) === t.id)).length

  return (
    <>
      <PageHeader title="Overview" description="What the Portal knows about your work: scanned repositories, connections and views." />
      <div className="space-y-6 p-6">
        {welcome && repos[0] && (
          <div className="flex items-center gap-4 rounded-xl border border-signal/40 bg-signal/10 px-5 py-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-700">
            <LogoMark className="size-8" />
            <div className="text-sm">
              <p className="font-medium">Your dashboard is unlocked.</p>
              <p className="text-muted-foreground">
                {repos[0].name} is scanned and {repos[0].integrations.length} {repos[0].integrations.length === 1 ? "integration was" : "integrations were"} found. Connect them and add views below.
              </p>
            </div>
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-3">
          <SummaryCard icon={<FolderGit2 className="size-4" />} title="Repositories" count={repos.length} href="/repositories">
            {repos.length ? (
              <ul className="space-y-1.5 text-sm">
                {repos.slice(0, 5).map((r) => (
                  <li key={r.id}>
                    <Link href={`/repositories/add?repo=${encodeURIComponent(r.id)}`} className="flex items-center gap-2 rounded-md px-1 py-0.5 hover:bg-muted">
                      <RepoMark repoId={r.id} name={r.name} size="sm" />
                      <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                      <span className="font-mono text-xs text-muted-foreground tabular-nums">{r.integrations.length} integrations</span>
                    </Link>
                  </li>
                ))}
                {repos.length > 5 && <li className="text-xs text-muted-foreground">+{repos.length - 5} more</li>}
              </ul>
            ) : (
              <Empty>No repository scanned yet. A scan finds the integrations a repository uses and suggests views for it.</Empty>
            )}
            <Button asChild size="sm" variant={repos.length ? "outline" : "default"} className="mt-auto self-start">
              <Link href="/repositories/add"><Plus data-icon="inline-start" /> Add repository</Link>
            </Button>
          </SummaryCard>

          <SummaryCard icon={<Plug className="size-4" />} title="Connections" count={connected.length} href="/connectors">
            {connected.length ? (
              <ul className="space-y-2 text-sm">
                {connected.map((c) => (
                  <li key={c.id} className="space-y-1">
                    <span className="flex items-center gap-2">
                      <span className="font-medium">{c.name}</span>
                      <ConnectorStatusBadge status="connected" />
                    </span>
                    <Capabilities caps={c.capabilities} />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>
                No connections configured — views show sample data until you add credentials.
              </Empty>
            )}
            {toConnect.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">Found in your repositories, not connected yet:</p>
                <div className="flex flex-wrap gap-1.5">
                  {toConnect.map((c) => (
                    <Button key={c.id} asChild size="sm" variant="outline">
                      <Link href={`/connectors#${c.id}`}>Connect {c.name}</Link>
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {proposed.length > 0 && (
              <Link href="/integrations" className="text-xs text-muted-foreground hover:underline">
                {proposed.length} new {proposed.length === 1 ? "connector" : "connectors"} proposed: {proposed.map((c) => c.name).join(", ")}
              </Link>
            )}
            {!connected.length && !toConnect.length && (
              <Button asChild size="sm" className="mt-auto self-start">
                <Link href="/templates/integrations">Browse integrations <ArrowRight data-icon="inline-end" /></Link>
              </Button>
            )}
          </SummaryCard>

          <SummaryCard icon={<LayoutGrid className="size-4" />} title="Views" count={views.length} href="/views">
            {views.length ? (
              <ul className="space-y-1 text-sm">
                {views.slice(0, 6).map((v) => (
                  <li key={v.id}>
                    <Link href={`/views/${v.id}`} className="hover:underline">{v.title}</Link>
                  </li>
                ))}
                {views.length > 6 && <li className="text-xs text-muted-foreground">+{views.length - 6} more below</li>}
              </ul>
            ) : (
              <Empty>Your dashboard is empty.{suggested > 0 && ` ${suggested} suggested views are ready to preview.`}</Empty>
            )}
            <Button asChild size="sm" variant={views.length ? "outline" : "default"} className="mt-auto self-start">
              <Link href="/views">Browse views</Link>
            </Button>
          </SummaryCard>
        </div>

        {views.length > 0 && (
          <section>
            <h2 className="mb-3 text-sm font-medium text-muted-foreground">Dashboard</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {views.map((v) => {
                const from = viewRepositories(v, repos)
                return (
                  <Card key={v.id} className="relative h-full transition-colors has-[a:hover]:bg-muted/40">
                    <CardHeader>
                      <CardTitle className="flex items-center justify-between gap-2">
                        <Link href={`/views/${v.id}`} className="after:absolute after:inset-0">{v.title}</Link>
                        <span className="relative z-10 flex items-center gap-1">
                          <Badge variant="outline">{v.createdBy}</Badge>
                          <RemoveViewButton viewId={v.id} title={v.title} reAddable={!!templateIdOf(v)} compact />
                        </span>
                      </CardTitle>
                      <CardDescription>{v.description ?? `${v.widgets.length} widgets`}</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {from.length > 0 && <RepoSources repos={from} />}
                      <RequirementChips requirements={viewRequirements(v, catalog)} />
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          </section>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bot className="size-4" /> Talk to the Portal from your AI agent
            </CardTitle>
            <CardDescription>
              The Portal has no AI inside. Any agent that speaks MCP — Claude Code, Cursor, the Claude Code plugin or the{" "}
              <code>devportal</code> CLI — can scan repositories, read the catalog of connectors &amp; blocks and create views.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 md:grid-cols-3">
            {examples.map((e) => (
              <div key={e} className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 font-mono text-sm">
                <Terminal className="size-3.5 shrink-0 text-muted-foreground" />
                {e}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
