import Link from "next/link"
import { Badge } from "@devportal/ui/components/badge"
import { Button } from "@devportal/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@devportal/ui/components/card"
import { addTemplateView, loadDemoScan } from "@/app/actions"
import { CredentialsForm } from "@/components/credentials-form"
import { PageHeader } from "@/components/page-header"
import { ConnectorStatusBadge } from "@/components/status-badge"
import { findTemplate, getCatalog, listViews, store } from "@/lib/gateway"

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

export default async function Onboarding() {
  const [scan, catalog, views] = await Promise.all([store.getScan(), getCatalog(), listViews()])
  const byId = new Map(catalog.connectors.map((c) => [c.id, c]))
  const existing = new Set(views.map((v) => v.id))
  const detected = scan?.integrations ?? []
  const supported = detected.map((d) => byId.get(d.connector)).filter((c) => c !== undefined)
  const templates = supported.flatMap((c) => c.templates).map((id) => findTemplate(id)!).filter(Boolean)

  return (
    <>
      <PageHeader title="Onboarding" description="Scan → integrations → credentials → views. The scan itself is done by your AI agent." />
      <div className="max-w-4xl space-y-8 p-6">
        <Step n={1} title="Scan the repository">
          {scan ? (
            <Card>
              <CardHeader>
                <CardTitle>{scan.repo.name}</CardTitle>
                <CardDescription>
                  Scanned {scan.scannedAt ? new Date(scan.scannedAt).toLocaleString() : ""} · {scan.apps.length} apps
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                {scan.apps.map((a) => (
                  <div key={a.path} className="flex gap-2">
                    <code className="text-muted-foreground">{a.path}</code>
                    <span>{a.framework}</span>
                    {a.deployTarget && <Badge variant="secondary">→ {a.deployTarget}</Badge>}
                  </div>
                ))}
                {scan.notes.map((n) => <p key={n} className="text-muted-foreground">{n}</p>)}
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3 text-sm">
              <p>No scan yet. In Claude Code (inside your project, with the <code>devportal</code> MCP server enabled) ask:</p>
              <pre className="rounded-md bg-muted p-3 font-mono">Zeskanuj to repo dla DevPortalu</pre>
              <p className="text-muted-foreground">
                Claude fetches the <Link className="underline" href="/api/prompts/scan-repo">scan-repo</Link> prompt, scans locally and calls{" "}
                <code>submit_scan_result</code>.
              </p>
              <form action={loadDemoScan}>
                <Button variant="outline" size="sm">Use demo scan result</Button>
              </form>
            </div>
          )}
        </Step>

        <Step n={2} title="Suggested integrations">
          {detected.length ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {detected.map((d) => {
                const c = byId.get(d.connector)
                return (
                  <Card key={d.connector} size="sm">
                    <CardHeader>
                      <CardTitle className="flex items-center justify-between">
                        {c?.name ?? d.connector}
                        <ConnectorStatusBadge status={c ? c.status : "unsupported"} />
                      </CardTitle>
                      <CardDescription>confidence: {d.confidence}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <ul className="list-disc pl-4 text-xs text-muted-foreground">
                        {d.evidence.map((e) => <li key={e}>{e}</li>)}
                      </ul>
                    </CardContent>
                  </Card>
                )
              })}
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
                  <CardContent><CredentialsForm connector={c} /></CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No supported integrations detected yet.</p>
          )}
        </Step>

        <Step n={4} title="Proposed views">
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
