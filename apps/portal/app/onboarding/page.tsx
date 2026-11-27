import Link from "next/link"
import { progressState, type DiscoveredConnector } from "@devportal/core"
import { Badge } from "@devportal/ui/components/badge"
import { Button } from "@devportal/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@devportal/ui/components/card"
import { addTemplateView, deleteScan } from "@/app/actions"
import { CredentialsForm } from "@/components/credentials-form"
import { HowToScan, Code } from "@/components/how-to-scan"
import { PageHeader } from "@/components/page-header"
import { RefreshWhileWaiting } from "@/components/refresh-while-waiting"
import { ScanProgressCard, ScanTimeline } from "@/components/scan-progress"
import { ConnectorStatusBadge } from "@/components/status-badge"
import { findTemplate, getDiscovery, listViews, store } from "@/lib/gateway"

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 font-medium">
        <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">{n}</span>
        {title}
      </h2>
      <div className="pl-8">{children}</div>
    </section>
  )
}

function Evidence({ c }: { c: DiscoveredConnector }) {
  return (
    <ul className="space-y-1 text-xs text-muted-foreground">
      {c.usages.map((u) => (
        <li key={u.repoId}>
          <span className="font-medium text-foreground">{u.repoName}</span> · {u.confidence}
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
  )
}

const RECENT_MS = 10 * 60_000

export default async function Onboarding() {
  const [{ scans, discovery }, views, allProgress] = await Promise.all([getDiscovery(), listViews(), store.listProgress()])
  // Live / stalled / failed runs, plus runs finished in the last few minutes (so the log stays visible after the scan lands).
  const progress = allProgress.filter((p) => p.status !== "done" || Date.now() - Date.parse(p.updatedAt) < RECENT_MS)
  const scanning = progress.some((p) => progressState(p) === "running")
  const existing = new Set(views.map((v) => v.id))
  const supported = discovery.connectors.filter((c) => c.connector)
  const proposed = discovery.connectors.filter((c) => c.status === "proposed")
  const unsupported = discovery.connectors.filter((c) => c.status === "unsupported")
  const templates = supported.flatMap((c) => c.connector!.templates).map((id) => findTemplate(id)).filter((t) => t !== undefined)

  return (
    <>
      <PageHeader title="Onboarding" description="Discovery → integrations → credentials → views. The scan itself is done by your AI agent." />
      <div className="max-w-5xl space-y-8 p-6">
        <Step n={1} title="Scanned repositories">
          <div className="space-y-3">
            {progress.map((p) => <ScanProgressCard key={p.repoId} progress={p} />)}
            {/* Always poll: a new scan can start at any time from Claude Code / the CLI. */}
            <RefreshWhileWaiting intervalMs={scanning ? 2000 : 4000} />
            {scans.map((scan) => (
              <Card key={scan.repo.id} size="sm">
                <CardHeader>
                  <CardTitle className="flex items-center justify-between gap-2">
                    <span>{scan.repo.name} <span className="font-mono text-xs font-normal text-muted-foreground">{scan.repo.id}</span></span>
                    <form action={deleteScan}>
                      <input type="hidden" name="repoId" value={scan.repo.id} />
                      <Button size="sm" variant="ghost">Remove</Button>
                    </form>
                  </CardTitle>
                  <CardDescription>
                    Scanned {scan.scannedAt ? new Date(scan.scannedAt).toLocaleString() : "?"} · {scan.apps.length} apps · {scan.integrations.length} integrations
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-1 text-sm">
                  {scan.apps.map((a) => (
                    <div key={a.path} className="flex flex-wrap items-center gap-2">
                      <code className="text-muted-foreground">{a.path}</code>
                      <span>{[a.framework, a.language].filter(Boolean).join(" · ")}</span>
                      {a.deployTargets.map((t) => <Badge key={t} variant="secondary">→ {t}</Badge>)}
                    </div>
                  ))}
                  {scan.notes.map((n) => <p key={n} className="text-muted-foreground">{n}</p>)}
                  {(() => {
                    const log = allProgress.find((p) => p.repoId === scan.repo.id && !progress.includes(p))
                    return log ? (
                      <details className="pt-2">
                        <summary className="cursor-pointer text-xs text-muted-foreground">Scan log ({log.events.length} steps)</summary>
                        <div className="pt-2"><ScanTimeline progress={log} /></div>
                      </details>
                    ) : null
                  })()}
                </CardContent>
              </Card>
            ))}
            <p className="pt-2 text-sm text-muted-foreground">Scan another repository with one of:</p>
            <HowToScan />
          </div>
        </Step>

        <Step n={2} title="Discovered integrations">
          {discovery.connectors.length ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {[...supported, ...unsupported].map((c) => (
                <Card key={c.id} size="sm">
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between">
                      {c.name}
                      <ConnectorStatusBadge status={c.status} />
                    </CardTitle>
                    <CardDescription>{c.category} · confidence: {c.confidence}</CardDescription>
                  </CardHeader>
                  <CardContent><Evidence c={c} /></CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Waiting for the scan.</p>
          )}
        </Step>

        <Step n={3} title="Credentials">
          {supported.length ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {supported.map((c) => (
                <Card key={c.id}>
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between">
                      {c.name} <ConnectorStatusBadge status={c.status} />
                    </CardTitle>
                  </CardHeader>
                  <CardContent><CredentialsForm connector={c.connector!} /></CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No supported integrations detected yet.</p>
          )}
        </Step>

        <Step n={4} title="Proposed connectors">
          {proposed.length ? (
            <div className="space-y-3">
              {proposed.map((c) => {
                const p = c.proposal!
                return (
                  <Card key={c.id}>
                    <CardHeader>
                      <CardTitle className="flex items-center justify-between">
                        {p.name} <ConnectorStatusBadge status="proposed" />
                      </CardTitle>
                      <CardDescription>
                        {p.category} · {p.description}
                        {p.docsUrl && (
                          <>
                            {" "}· <a className="underline" href={p.docsUrl} target="_blank" rel="noreferrer">API docs</a>
                          </>
                        )}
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
                              {f.required && <span className="text-red-500">*</span>} {f.secret && <Badge variant="outline" className="text-[10px]">secret</Badge>}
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
          ) : (
            <p className="text-sm text-muted-foreground">Nothing to propose — every detected integration has a connector.</p>
          )}
        </Step>

        <Step n={5} title="Proposed views">
          <div className="space-y-2">
            {templates.map((t) => (
              <div key={t.id} className="flex items-center justify-between rounded-md border px-3 py-2">
                <div>
                  <div className="text-sm font-medium">{t.title}</div>
                  <div className="text-xs text-muted-foreground">{t.description}</div>
                </div>
                {existing.has(t.id) ? (
                  <Button asChild size="sm" variant="ghost"><Link href={`/views/${t.id}`}>Open</Link></Button>
                ) : (
                  <form action={addTemplateView}>
                    <input type="hidden" name="templateId" value={t.id} />
                    <Button size="sm">Add view</Button>
                  </form>
                )}
              </div>
            ))}
            <p className="pt-1 text-sm text-muted-foreground">
              For tailored views ask Claude Code: <em>„Zaproponuj widoki dla tego projektu”</em> (prompt{" "}
              <Link className="underline" href="/api/prompts/suggest-views">suggest-views</Link>).
            </p>
          </div>
        </Step>
      </div>
    </>
  )
}
