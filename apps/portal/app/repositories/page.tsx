import { repoParams } from "@bodash/core"
import Link from "next/link"
import { ArrowRight, Clock, FolderPlus, GitCommitHorizontal, Plus } from "lucide-react"
import type { Repository, ViewSpec } from "@bodash/core"
import { Badge } from "@bodash/ui/components/badge"
import { Button } from "@bodash/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { deleteScan } from "@/app/actions"
import { RepoConnectionSelect } from "@/components/connection-controls"
import { CopyButton } from "@/components/copy-button"
import { PageHeader } from "@/components/page-header"
import { RepoMark, repoStyle } from "@/components/repo-identity"
import { ConnectorStatusBadge } from "@/components/status-badge"
import { canAdmin, canEdit } from "@/lib/permissions"
import { connectionsOverview, getCatalog, listRepositories, listViews, scanFreshness, viewRepositories, type Freshness } from "@/lib/gateway"
import { connectors } from "@/lib/plugins"

export const metadata = { title: "Repositories" }

const RESCAN = "/mcp__bodash__scan-repo"

function FreshnessBadge({ f }: { f: Freshness }) {
  if (f.stale)
    return (
      <Badge variant="outline" title={f.reason} className="gap-1 border-transparent bg-warning/10 text-warning">
        <Clock data-icon="inline-start" /> scan may be stale
      </Badge>
    )
  return (
    <Badge variant="outline" className="gap-1 border-transparent bg-success/10 text-success" title="Scan matches the repository">
      up to date
    </Badge>
  )
}

async function RepoCard({
  repo,
  views,
  catalog,
  overview,
}: {
  repo: Repository
  views: ViewSpec[]
  catalog: Awaited<ReturnType<typeof getCatalog>>
  overview: Awaited<ReturnType<typeof connectionsOverview>>
}) {
  const [freshness, editable, admin] = await Promise.all([scanFreshness(repo), canEdit(), canAdmin()])
  const bound = views.filter((v) => viewRepositories(v, [repo]).length > 0)
  const connections = repo.integrations
    .map((id) => ({ id, connector: connectors.get(id), status: catalog.connectors.find((c) => c.id === id)?.status }))
    .filter((c) => c.connector)
  return (
    <Card id={encodeURIComponent(repo.id)} style={repoStyle(repo.id)} className="scroll-mt-6 border-t-4 border-t-(--repo)">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <RepoMark repoId={repo.id} name={repo.name} />
          <span className="min-w-0 flex-1 truncate">{repo.name}</span>
          <FreshnessBadge f={freshness} />
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <code>{repo.id}</code>
          {repo.headSha && (
            <span className="flex items-center gap-1 font-mono text-xs"><GitCommitHorizontal className="size-3" /> {repo.headSha.slice(0, 7)}</span>
          )}
          {repo.scannedAt && <span suppressHydrationWarning className="text-xs">scanned {new Date(repo.scannedAt).toLocaleString()}</span>}
        </CardDescription>
        {freshness.stale && (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-warning/10 px-3 py-2 text-xs">
            <span className="flex-1">{freshness.reason} — rescan to refresh its integrations:</span>
            <code className="rounded bg-background px-1.5 py-0.5">{RESCAN}</code>
            <CopyButton value={RESCAN} />
          </div>
        )}
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-muted-foreground">Connections</div>
            <ul className="space-y-1 text-sm">
              {connections.map(({ id, connector, status }) => {
                const params = Object.entries(repoParams(connector!, repo))
                const accounts = overview.accounts(id)
                const binding = repo.bindings[id]
                return (
                  <li key={id} className="flex flex-wrap items-center gap-2">
                    <Link href={`/connectors#${id}`} className="font-medium hover:underline">{connector!.manifest.name}</Link>
                    {status && <ConnectorStatusBadge status={status === "connected" ? "connected" : "available"} />}
                    {params.map(([k, v]) => <code key={k} className="text-xs text-muted-foreground">{k}: {v}</code>)}
                    {binding && accounts.length > 1 && admin ? (
                      <RepoConnectionSelect
                        repoId={repo.id}
                        connectorId={id}
                        value={binding.connection}
                        picked={overview.picked(repo.id, id)}
                        primary={overview.primary(id)}
                        options={accounts.map((a) => ({ id: a.id, label: a.label }))}
                      />
                    ) : (
                      binding && (accounts.length > 1 || accounts[0]?.name) && <span className="text-xs text-muted-foreground">via {accounts.find((a) => a.id === binding.connection)?.label ?? accounts[0]?.label}</span>
                    )}
                  </li>
                )
              })}
              {!connections.length && <li className="text-muted-foreground">No supported integrations found.</li>}
            </ul>
          </div>
        </div>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-muted-foreground">Views reading it</div>
            <ul className="space-y-1 text-sm">
              {bound.map((v) => (
                <li key={v.id}>
                  <Link href={`/views/${v.id}`} className="hover:underline">{v.title}</Link>
                </li>
              ))}
              {!bound.length && <li className="text-muted-foreground">None yet.</li>}
            </ul>
            <Button asChild size="sm" variant="ghost" className="-ml-2 text-muted-foreground">
              <Link href={`/repositories/add?repo=${encodeURIComponent(repo.id)}`}>Integrations &amp; views for this repository <ArrowRight data-icon="inline-end" /></Link>
            </Button>
          </div>
          {editable && (
            <form action={deleteScan}>
              <input type="hidden" name="repoId" value={repo.id} />
              <Button size="sm" variant="outline">Remove repository</Button>
            </form>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default async function RepositoriesPage() {
  const [repos, views, catalog, overview, editable] = await Promise.all([listRepositories(), listViews(), getCatalog(), connectionsOverview(), canEdit()])
  return (
    <>
      <PageHeader
        title="Repositories"
        actions={
          editable && (
            <Button asChild size="sm">
              <Link href="/repositories/add"><FolderPlus data-icon="inline-start" /> Add repository</Link>
            </Button>
          )
        }
      />
      <div className="max-w-5xl space-y-4 p-6">
        {repos.map((r) => <RepoCard key={r.id} repo={r} views={views} catalog={catalog} overview={overview} />)}
        {/* Always last: the slot for the next repository. */}
        {!editable && !repos.length && <p className="text-sm text-muted-foreground">No repository scanned yet. An editor adds them.</p>}
        {editable && <Link
          href="/repositories/add"
          className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-muted-foreground/20 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
        >
          <span className="flex size-8 items-center justify-center rounded-md border border-dashed border-current">
            <Plus className="size-4" />
          </span>
          {repos.length ? "Add repository" : "No repository scanned yet — add your first one"}
        </Link>}
      </div>
    </>
  )
}
