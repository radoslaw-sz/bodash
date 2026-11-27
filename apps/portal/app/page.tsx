import Link from "next/link"
import { ArrowRight, Bot, Terminal } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@devportal/ui/components/card"
import { Badge } from "@devportal/ui/components/badge"
import { PageHeader } from "@/components/page-header"
import { ConnectorStatusBadge } from "@/components/status-badge"
import { getCatalog, listViews, store } from "@/lib/gateway"

const examples = [
  "Zeskanuj repo i skonfiguruj DevPortal",
  "Pokaż mi deploymenty produkcyjne z Vercela obok runów CI z GitHuba",
  "Narysuj połączenie tasków z JIRA z commitami",
]

export default async function Home() {
  const [views, catalog, scans] = await Promise.all([listViews(), getCatalog(), store.listScans()])
  return (
    <>
      <PageHeader title="Overview" description="Dashboard configured by your AI agent through the DevPortal MCP gateway." />
      <div className="grid gap-6 p-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bot className="size-4" /> Talk to the Portal from Claude Code
            </CardTitle>
            <CardDescription>
              The Portal has no AI inside. It serves prompts, a catalog of connectors &amp; blocks, and accepts declarative views.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {examples.map((e) => (
              <div key={e} className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 font-mono text-sm">
                <Terminal className="size-3.5 shrink-0 text-muted-foreground" />
                {e}
              </div>
            ))}
            {scans.length === 0 && (
              <Link href="/onboarding" className="inline-flex items-center gap-1 pt-2 text-sm font-medium hover:underline">
                Start onboarding <ArrowRight className="size-3.5" />
              </Link>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Connectors</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {catalog.connectors.map((c) => (
              <Link key={c.id} href="/connectors" className="flex items-center justify-between rounded-md px-2 py-1.5 hover:bg-muted">
                <span className="text-sm font-medium">{c.name}</span>
                <ConnectorStatusBadge status={c.status} />
              </Link>
            ))}
          </CardContent>
        </Card>

        <div className="lg:col-span-3">
          <h2 className="mb-3 text-sm font-medium text-muted-foreground">Views</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {views.map((v) => (
              <Link key={v.id} href={`/views/${v.id}`}>
                <Card className="h-full transition-colors hover:bg-muted/40">
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between gap-2">
                      {v.title}
                      <Badge variant="outline">{v.createdBy}</Badge>
                    </CardTitle>
                    <CardDescription>{v.description ?? `${v.widgets.length} widgets`}</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-1">
                    {[...new Set(v.widgets.map((w) => w.block))].map((b) => (
                      <Badge key={b} variant="secondary" className="font-mono text-[11px]">{b}</Badge>
                    ))}
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </>
  )
}
