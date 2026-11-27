import Link from "next/link"
import { ArrowRight, Box, ChevronDown, CircleX, PauseCircle, Plug, Plus } from "lucide-react"
import { progressState, type DiscoveredConnector, type ScanProgress, type ScanResult } from "@devportal/core"
import { Badge } from "@devportal/ui/components/badge"
import { Button } from "@devportal/ui/components/button"
import { LogoMark } from "@devportal/ui/components/logo"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@devportal/ui/components/card"
import { cn } from "@devportal/ui/lib/utils"
import { addTemplateView, deleteScan } from "@/app/actions"
import { CredentialsForm } from "@/components/credentials-form"
import { HowToScan, Code } from "@/components/how-to-scan"
import { PageHeader } from "@/components/page-header"
import { RefreshWhileWaiting } from "@/components/refresh-while-waiting"
import { RepoMark, RepoSources, repoStyle } from "@/components/repo-identity"
import { ScanProgressCard, ScanTimeline } from "@/components/scan-progress"
import { ConfidenceBadge, ConnectorStatusBadge } from "@/components/status-badge"
import { findTemplate, getDiscovery, listViews, store } from "@/lib/gateway"

/** A finished run stays expanded (full progress card) this long after it lands. */
const RECENT_MS = 10 * 60_000

const enter = "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-700 motion-safe:fill-mode-both"

type Repo = { id: string; name: string; scan?: ScanResult; progress?: ScanProgress; at: string; live: boolean; scanning: boolean }

function collectRepos(scans: ScanResult[], progress: ScanProgress[]): Repo[] {
  const byId = new Map<string, Repo>()
  for (const s of scans) byId.set(s.repo.id, { id: s.repo.id, name: s.repo.name, scan: s, at: s.scannedAt ?? "", live: false, scanning: false })
  for (const p of progress) {
    const state = progressState(p)
    const prev = byId.get(p.repoId)
    const live = state !== "done" || Date.now() - Date.parse(p.updatedAt) < RECENT_MS
    byId.set(p.repoId, {
      id: p.repoId,
      name: p.repoName ?? prev?.name ?? p.repoId,
      scan: prev?.scan,
      progress: p,
      at: p.updatedAt > (prev?.at ?? "") ? p.updatedAt : prev!.at,
      live,
      scanning: state === "running",
    })
  }
  return [...byId.values()].sort((a, b) => b.at.localeCompare(a.at))
}

// ---- sources -----------------------------------------------------------------

/** Chips shown before the rest folds into "+N more". */
const VISIBLE_SOURCES = 8

function SourceStatus({ repo }: { repo: Repo }) {
  const state = repo.progress ? progressState(repo.progress) : "done"
  if (state === "running") return <span className="size-2 rounded-full bg-signal motion-safe:animate-pulse" title="Scanning" />
  if (state === "failed") return <CircleX className="size-3.5 text-destructive" aria-label="Scan failed" />
  if (state === "stalled") return <PauseCircle className="size-3.5 text-warning" aria-label="No updates" />
  if (!repo.scan) return null
  return (
    <span className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
      <span className="flex items-center gap-0.5" title="apps"><Box className="size-3" />{repo.scan.apps.length}</span>
      <span className="flex items-center gap-0.5" title="integrations"><Plug className="size-3" />{repo.scan.integrations.length}</span>
    </span>
  )
}

/** One scanned repository as a compact chip; click for details and Remove. Only one open at a time (`name`). */
function SourceChip({ repo }: { repo: Repo }) {
  const { scan, progress } = repo
  return (
    <details name="source" style={repoStyle(repo.id)} className={cn("group/chip relative open:z-40", enter)}>
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg border border-(--repo)/40 bg-card py-1 pr-2 pl-1 text-sm transition-colors select-none hover:bg-(--repo)/10 group-open/chip:bg-(--repo)/10 [&::-webkit-details-marker]:hidden">
        <RepoMark repoId={repo.id} name={repo.name} size="chip" />
        <span className="max-w-48 truncate font-medium">{repo.name}</span>
        <SourceStatus repo={repo} />
        <ChevronDown className="size-3.5 text-muted-foreground transition-transform group-open/chip:rotate-180" />
      </summary>
      <div className="absolute top-full left-0 z-30 mt-2 w-96 max-w-[calc(100vw-2rem)] space-y-3 rounded-xl border bg-popover p-4 text-xs text-popover-foreground shadow-lg">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="truncate font-mono text-muted-foreground">{repo.id}</div>
            {scan?.scannedAt && <div suppressHydrationWarning className="text-muted-foreground">Scanned {new Date(scan.scannedAt).toLocaleString()}</div>}
          </div>
          <form action={deleteScan} className="shrink-0">
            <input type="hidden" name="repoId" value={repo.id} />
            <Button size="sm" variant="outline">Remove</Button>
          </form>
        </div>
        {scan && scan.apps.length > 0 && (
          <div className="space-y-1">
            {scan.apps.map((a) => (
              <div key={a.path} className="flex flex-wrap items-center gap-1.5">
                <code className="text-muted-foreground">{a.path}</code>
                <span>{[a.framework, a.language].filter(Boolean).join(" · ")}</span>
                {a.deployTargets.map((t) => <Badge key={t} variant="secondary" className="text-[10px]">→ {t}</Badge>)}
              </div>
            ))}
          </div>
        )}
        {scan?.notes.map((n) => <p key={n} className="text-muted-foreground">{n}</p>)}
        {progress && progress.events.length > 0 && (
          <details>
            <summary className="cursor-pointer text-muted-foreground">Scan log ({progress.events.length} steps)</summary>
            <div className="max-h-80 overflow-y-auto pt-3"><ScanTimeline progress={progress} /></div>
          </details>
        )}
      </div>
    </details>
  )
}

/** Sources of the pool: every repo as a chip, overflow folded, plus the slot for the next repo (CSS-only toggles). */
function Sources({ repos }: { repos: Repo[] }) {
  const shown = repos.slice(0, VISIBLE_SOURCES)
  const rest = repos.slice(VISIBLE_SOURCES)
  return (
    <div className="space-y-3">
      <input id="add-repo" type="checkbox" className="sr-only" defaultChecked={repos.length === 0} />
      <input id="more-sources" type="checkbox" className="sr-only" />
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">From</span>
        {shown.map((r) => <SourceChip key={r.id} repo={r} />)}
        {rest.length > 0 && (
          <>
            <div className="hidden group-has-[#more-sources:checked]/src:contents">
              {rest.map((r) => <SourceChip key={r.id} repo={r} />)}
            </div>
            <label htmlFor="more-sources" className="cursor-pointer rounded-lg px-2 py-1 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
              <span className="group-has-[#more-sources:checked]/src:hidden">+{rest.length} more</span>
              <span className="hidden group-has-[#more-sources:checked]/src:inline">Show less</span>
            </label>
          </>
        )}
        <label
          htmlFor="add-repo"
          className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-muted-foreground/40 py-1 pr-3 pl-1 text-sm text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground group-has-[#add-repo:checked]/src:border-primary group-has-[#add-repo:checked]/src:text-foreground"
        >
          <span className="flex size-6 items-center justify-center rounded-md border border-dashed border-current"><Plus className="size-3.5" /></span>
          {repos.length ? "Add repository" : "Scan your first repository"}
        </label>
      </div>
      <div className="hidden group-has-[#add-repo:checked]/src:block">
        <HowToScan />
      </div>
    </div>
  )
}

// ---- pool ----------------------------------------------------------------------

function PoolSection({ title, count, browse, children }: { title: string; count: number; browse?: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-baseline gap-2 text-sm font-medium">
          {title}
          <span className="font-mono text-xs text-muted-foreground tabular-nums">{count}</span>
        </h3>
        {browse && (
          <Button asChild size="sm" variant="ghost" className="text-muted-foreground">
            <Link href={browse.href}>
              {browse.label} <ArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        )}
      </div>
      {children}
    </section>
  )
}

const sourcesOf = (c: DiscoveredConnector) => c.usages.map((u) => ({ id: u.repoId, name: u.repoName }))

function Evidence({ c }: { c: DiscoveredConnector }) {
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">Evidence</summary>
      <ul className="space-y-1 pt-1.5">
        {c.usages.map((u) => (
          <li key={u.repoId}>
            <span className="flex items-center gap-2">
              <span className="font-medium text-foreground">{u.repoName}</span>
              <ConfidenceBadge confidence={u.confidence} />
            </span>
            <ul className="list-disc pl-4">
              {u.evidence.map((e, i) => (
                <li key={i}>
                  <code>{e.path}</code>
                  {e.detail && ` — ${e.detail}`}
                </li>
              ))}
            </ul>
            {Object.keys(u.identifiers).length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {Object.entries(u.identifiers).map(([k, v]) => (
                  <Badge key={k} variant="outline" className="font-mono text-[10px]">{k}: {v}</Badge>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}

function IntegrationCard({ c }: { c: DiscoveredConnector }) {
  return (
    <Card size="sm" className={enter}>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          {c.name}
          <span className="flex flex-wrap items-center justify-end gap-1.5">
            <ConfidenceBadge confidence={c.confidence} />
            <ConnectorStatusBadge status={c.status} />
          </span>
        </CardTitle>
        <CardDescription className="space-y-2">
          <span className="block">{c.category}</span>
          <RepoSources repos={sourcesOf(c)} />
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        <Evidence c={c} />
        {c.connector && <CredentialsForm connector={c.connector} />}
      </CardContent>
    </Card>
  )
}

/** Placeholder for a repo still being scanned: what it found so far is on its way into the pool. */
function IncomingCard({ repo }: { repo: Repo }) {
  const found = (repo.progress?.events ?? []).flatMap((e) => e.findings).filter((f) => f.kind === "integration" || f.kind === "proposal")
  return (
    <div style={repoStyle(repo.id)} className={cn("flex min-h-32 flex-col gap-3 rounded-xl border-2 border-dashed border-(--repo)/50 bg-(--repo)/5 p-4 text-sm", enter)}>
      <div className="flex items-center gap-2">
        <RepoMark repoId={repo.id} name={repo.name} size="sm" className="motion-safe:animate-pulse" />
        <span className="font-medium">{repo.name}</span>
        <span className="ml-auto size-2 rounded-full bg-signal motion-safe:animate-ping" />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {found.map((f, i) => (
          <Badge key={i} variant="outline" className="border-dashed font-normal motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95">
            {f.label}
          </Badge>
        ))}
        {found.length === 0 && <span className="h-5 w-24 rounded bg-(--repo)/15 motion-safe:animate-pulse" />}
      </div>
    </div>
  )
}

function WelcomeBanner({ repo, integrations }: { repo: string; integrations: number }) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-signal/40 bg-signal/10 px-5 py-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-700">
      <LogoMark className="size-8" />
      <div className="text-sm">
        <p className="font-medium">Your dashboard is unlocked.</p>
        <p className="text-muted-foreground">
          {repo} is scanned and {integrations} {integrations === 1 ? "integration was" : "integrations were"} discovered. Connect them below, then pick your first views.
        </p>
      </div>
    </div>
  )
}

export default async function Onboarding({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const { welcome } = await searchParams
  const [{ scans, discovery }, views, allProgress] = await Promise.all([getDiscovery(), listViews(), store.listProgress()])
  const repos = collectRepos(scans, allProgress)
  const scanning = repos.filter((r) => r.scanning)
  const existing = new Set(views.map((v) => v.id))
  const supported = discovery.connectors.filter((c) => c.connector)
  const proposed = discovery.connectors.filter((c) => c.status === "proposed")
  const unsupported = discovery.connectors.filter((c) => c.status === "unsupported")
  const templates = [...new Set(supported.flatMap((c) => c.connector!.templates))]
    .map((id) => findTemplate(id))
    .filter((t) => t !== undefined)
    .map((t) => {
      const from = supported.filter((c) => c.connector!.templates.includes(t.id)).flatMap(sourcesOf)
      return { t, from: [...new Map(from.map((r) => [r.id, r])).values()] }
    })

  return (
    <>
      <PageHeader title="Onboarding" description="Every scanned repository feeds one shared pool of integrations, credentials and views." />
      {/* Always poll: a new scan can start at any time from Claude Code / the CLI. */}
      <RefreshWhileWaiting intervalMs={scanning.length ? 2000 : 4000} />
      <div className="max-w-5xl space-y-6 p-6">
        {welcome && scans[0] && <WelcomeBanner repo={scans[0].repo.name} integrations={discovery.connectors.length} />}

        {/* Live runs (scanning, failed, just finished) get the full progress card; afterwards they fold into a source chip. */}
        {repos
          .filter((r) => r.live && r.progress)
          .map((r) => (
            <ScanProgressCard
              key={r.id}
              progress={r.progress!}
              collapsed
              mark={<RepoMark repoId={r.id} name={r.name} />}
             
              style={repoStyle(r.id)}
              className="border-t-4 border-(--repo)"
            />
          ))}

        {/* Pool: the union of all scans. Its sources sit in its own header. */}
        <section className="group/src space-y-8 rounded-2xl border bg-muted/30 p-5 sm:p-6">
          <header className="space-y-4 border-b pb-5">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="font-medium">Discovered</h2>
                <p className="text-sm text-muted-foreground">
                  {discovery.connectors.length} integrations from {scans.length} {scans.length === 1 ? "repository" : "repositories"}
                </p>
              </div>
              {scanning.length > 0 && (
                <Badge className="gap-1.5 bg-signal/15 text-signal-foreground">
                  <span className="size-1.5 rounded-full bg-signal motion-safe:animate-pulse" />
                  scanning {scanning.map((r) => r.name).join(", ")}
                </Badge>
              )}
            </div>
            <Sources repos={repos} />
          </header>

          <PoolSection title="Integrations" count={supported.length + unsupported.length} browse={{ href: "/integrations", label: "Browse integrations" }}>
            <div className="grid gap-3 sm:grid-cols-2">
              {[...supported, ...unsupported].map((c) => <IntegrationCard key={c.id} c={c} />)}
              {scanning.map((r) => <IncomingCard key={r.id} repo={r} />)}
              {supported.length + unsupported.length + scanning.length === 0 && (
                <div className="flex min-h-24 items-center justify-center rounded-xl border-2 border-dashed border-muted-foreground/20 text-sm text-muted-foreground">
                  Nothing discovered yet
                </div>
              )}
            </div>
          </PoolSection>

          {proposed.length > 0 && (
            <PoolSection title="Proposed connectors" count={proposed.length}>
              <div className="space-y-3">
                {proposed.map((c) => {
                  const p = c.proposal!
                  return (
                    <Card key={c.id} className={enter}>
                      <CardHeader>
                        <CardTitle className="flex items-center justify-between">
                          {p.name} <ConnectorStatusBadge status="proposed" />
                        </CardTitle>
                        <CardDescription className="space-y-2">
                          <span className="block">
                            {p.category} · {p.description}
                            {p.docsUrl && (
                              <>
                                {" "}· <a className="underline" href={p.docsUrl} target="_blank" rel="noreferrer">API docs</a>
                              </>
                            )}
                          </span>
                          <RepoSources repos={sourcesOf(c)} />
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="grid gap-4 text-sm md:grid-cols-3">
                        <div>
                          <div className="mb-1 text-xs font-medium text-muted-foreground">Resources → entities</div>
                          <ul className="space-y-1">
                            {p.resources.map((r) => (
                              <li key={r.id}>
                                <code>{r.id}</code> → <Badge variant="outline">{r.entity}</Badge>
                                <div className="text-xs text-muted-foreground">{r.description}</div>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <div className="mb-1 text-xs font-medium text-muted-foreground">Credentials needed</div>
                          <ul className="space-y-0.5 text-xs">
                            {p.credentials.map((f) => (
                              <li key={f.key}>
                                {f.label}
                                {f.required && <span className="text-destructive">*</span>} {f.secret && <Badge variant="outline" className="text-[10px]">secret</Badge>}
                              </li>
                            ))}
                          </ul>
                          <div className="mt-3"><Evidence c={c} /></div>
                        </div>
                        <div className="space-y-2">
                          <div className="text-xs font-medium text-muted-foreground">Build it (Claude Code, in the devportal repo)</div>
                          <Code>/mcp__devportal__build-connector {c.id}</Code>
                          <Link className="text-xs underline" href={`/api/prompts/build-connector?id=${encodeURIComponent(c.id)}`}>
                            view prompt
                          </Link>
                        </div>
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            </PoolSection>
          )}

          <PoolSection title="Views" count={templates.length} browse={{ href: "/views", label: "Browse views" }}>
            <div className="space-y-2">
              {templates.map(({ t, from }) => (
                <div key={t.id} className="flex items-center justify-between gap-3 rounded-md border bg-card px-3 py-2">
                  <div className="min-w-0 space-y-1">
                    <div className="text-sm font-medium">{t.title}</div>
                    <div className="text-xs text-muted-foreground">{t.description}</div>
                    <RepoSources repos={from} />
                  </div>
                  {existing.has(t.id) ? (
                    <Button asChild size="sm" variant="ghost"><Link href={`/views/${t.id}`}>Preview</Link></Button>
                  ) : (
                    <form action={addTemplateView}>
                      <input type="hidden" name="templateId" value={t.id} />
                      <Button size="sm">Add view</Button>
                    </form>
                  )}
                </div>
              ))}
              <p className="pt-1 text-sm text-muted-foreground">
                For tailored views ask Claude Code: <em>"Suggest views for this project"</em> (prompt{" "}
                <Link className="underline" href="/api/prompts/suggest-views">suggest-views</Link>).
              </p>
            </div>
          </PoolSection>
        </section>
      </div>
    </>
  )
}
