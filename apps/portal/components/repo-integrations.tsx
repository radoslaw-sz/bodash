import Link from "next/link"
import { CheckCircle2, Hammer } from "lucide-react"
import type { DiscoveredConnector, DiscoveryUsage } from "@bodash/core"
import { Badge } from "@bodash/ui/components/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { Capabilities } from "@/components/capabilities"
import { CredentialsForm } from "@/components/credentials-form"
import { DismissButton, HiddenSuggestions } from "@/components/dismiss-button"
import { Code } from "@/components/code-lines"
import { ConfidenceBadge, ConnectorStatusBadge } from "@/components/status-badge"
import { TemplateActions } from "@/components/template-actions"
import { RequirementChips } from "@/components/view-requirements"
import { templateRow } from "@/lib/browse"
import { findTemplate, getDiscovery, listRepositories, listViews } from "@/lib/gateway"
import { ownConnectorId, projectNamespace } from "@/lib/namespace"

function Section({ title, hint, count, children }: { title: string; hint?: string; count: number; children: React.ReactNode }) {
  if (!count) return null
  return (
    <section className="space-y-3">
      <div>
        <h3 className="flex items-baseline gap-2 text-sm font-medium">
          {title}
          <span className="font-mono text-xs text-muted-foreground tabular-nums">{count}</span>
        </h3>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  )
}

function Evidence({ usage }: { usage: DiscoveryUsage }) {
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">Why: {usage.evidence.length} {usage.evidence.length === 1 ? "finding" : "findings"}</summary>
      <ul className="list-disc space-y-0.5 pt-1.5 pl-4">
        {usage.evidence.map((e, i) => (
          <li key={i}>
            <code>{e.path}</code>
            {e.detail && ` — ${e.detail}`}
          </li>
        ))}
      </ul>
      {Object.keys(usage.identifiers).length > 0 && (
        <div className="flex flex-wrap gap-1 pt-1.5">
          {Object.entries(usage.identifiers).map(([k, v]) => (
            <Badge key={k} variant="outline" className="font-mono text-xs">{k}: {v}</Badge>
          ))}
        </div>
      )}
    </details>
  )
}

const usageIn = (c: DiscoveredConnector, repoId: string) => c.usages.find((u) => u.repoId === repoId)!

/**
 * What one repository needs: integrations it uses split by what is left to do
 * (already connected → nothing; available → connect; proposed → build the
 * connector), plus the views that fit it. Hidden suggestions stay hidden.
 */
export async function RepoIntegrations({ repoId }: { repoId: string }) {
  const [{ discovery, catalog, dismissed }, repos, views] = await Promise.all([getDiscovery(), listRepositories(), listViews()])
  const repo = repos.find((r) => r.id === repoId)
  if (!repo) return null
  const used = discovery.connectors.filter((c) => c.usages.some((u) => u.repoId === repoId))
  const visible = used.filter((c) => !c.dismissed)
  const connected = visible.filter((c) => c.status === "connected")
  const available = visible.filter((c) => c.status === "available")
  const proposed = visible.filter((c) => c.status === "proposed")
  const unsupported = visible.filter((c) => c.status === "unsupported")
  const hidden = used.filter((c) => c.dismissed).map((c) => ({ id: c.id, name: c.name }))

  const rowCtx = { repos: [repo], views, catalog, dismissedViews: dismissed.views }
  const templates = [...new Set([...connected, ...available].flatMap((c) => c.connector!.templates))]
    .map((id) => findTemplate(id))
    .filter((t) => t !== undefined)
    .map((t) => templateRow(t, rowCtx))
    .filter((r) => !r.dismissed)

  return (
    <div className="space-y-8">
      {!visible.length && (
        <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
          No integrations were found in {repo.name}. You can still connect any integration from <Link className="underline" href="/templates/integrations">All integrations</Link>.
        </p>
      )}

      <Section title="Already connected" hint="Their connections serve this repository too — nothing to set up." count={connected.length}>
        <ul className="divide-y rounded-lg border bg-card">
          {connected.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
              <CheckCircle2 className="size-4 text-success" />
              <span className="font-medium">{c.name}</span>
              <Capabilities caps={c.connector!.capabilities} />
              <span className="ml-auto"><Evidence usage={usageIn(c, repoId)} /></span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Connect" hint="Supported by BoDash — enter credentials to see live data. Credentials stay in BoDash, never in the chat." count={available.length}>
        <div className="grid gap-3 sm:grid-cols-2">
          {available.map((c) => (
            <Card key={c.id} size="sm">
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2">
                  {c.name}
                  <span className="flex items-center gap-1.5">
                    <ConfidenceBadge confidence={usageIn(c, repoId).confidence} />
                    <DismissButton kind="integrations" id={c.id} label="" />
                  </span>
                </CardTitle>
                <CardDescription className="space-y-2">
                  <span className="block">{c.connector!.description}</span>
                  <Evidence usage={usageIn(c, repoId)} />
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col">
                <CredentialsForm connector={c.connector!} />
              </CardContent>
            </Card>
          ))}
        </div>
      </Section>

      <Section title="New connectors proposed" hint="BoDash has no connector for these yet — the scan proposed one. Build it from the bodash repo with your AI agent." count={proposed.length}>
        <div className="space-y-3">
          {proposed.map((c) => {
            const p = c.proposal!
            return (
              <Card key={c.id} size="sm">
                <CardHeader>
                  <CardTitle className="flex items-center justify-between gap-2">
                    {p.name}
                    <span className="flex items-center gap-1.5">
                      <DismissButton kind="integrations" id={c.id} />
                      <ConnectorStatusBadge status="proposed" />
                    </span>
                  </CardTitle>
                  <CardDescription className="space-y-2">
                    <span className="block">{p.category} · {p.description}</span>
                    <Evidence usage={usageIn(c, repoId)} />
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 text-sm md:grid-cols-2">
                  <div>
                    <div className="mb-1 text-xs font-medium text-muted-foreground">Resources → entities</div>
                    <ul className="space-y-0.5 text-xs">
                      {p.resources.map((r) => (
                        <li key={r.id}><code>{r.id}</code> → <Badge variant="outline" className="text-xs">{r.entity}</Badge></li>
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Hammer className="size-3.5" /> Build it</div>
                    <Code>/mcp__bodash__build-connector {ownConnectorId(c.id)}</Code>
                    <p className="text-xs text-muted-foreground">
                      {projectNamespace()
                        ? <>Your own connector, in your BoDash project. Built into BoDash for everyone instead (a pull request, from a bodash checkout): <code>{c.id}</code>.</>
                        : <>A built-in connector (a pull request, from a bodash checkout). Your own, in your BoDash project: <code>&lt;namespace&gt;.{c.id}</code>.</>}
                    </p>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      </Section>

      <Section title="Also found" hint="No connector and no proposal yet — ask your AI agent to propose one." count={unsupported.length}>
        <div className="flex flex-wrap gap-2">
          {unsupported.map((c) => (
            <span key={c.id} className="inline-flex items-center gap-1 rounded-md border bg-card py-0.5 pr-0.5 pl-2 text-sm">
              {c.name}
              <DismissButton kind="integrations" id={c.id} label="" />
            </span>
          ))}
        </div>
      </Section>

      <HiddenSuggestions kind="integrations" items={hidden} />

      <Section title="Views for this repository" hint="Sample data until the integration is connected. Pick repositories on the view once it is on the dashboard." count={templates.length}>
        <div className="space-y-2">
          {templates.map(({ template: t, repos: from, instances, requires }) => (
            <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card px-3 py-2">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-sm font-medium">{t.title}</div>
                <div className="text-xs text-muted-foreground">{t.description}</div>
                <RequirementChips requirements={requires} />
              </div>
              <TemplateActions templateId={t.id} title={t.title} repos={from} instances={instances} dismissible />
            </div>
          ))}
        </div>
      </Section>
    </div>
  )
}
