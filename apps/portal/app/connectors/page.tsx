import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@devportal/ui/components/card"
import { Capabilities } from "@/components/capabilities"
import { CredentialsForm } from "@/components/credentials-form"
import { PageHeader } from "@/components/page-header"
import { RepoSources } from "@/components/repo-identity"
import { ConnectorStatusBadge } from "@/components/status-badge"
import { getCatalog, listRepositories } from "@/lib/gateway"
import { connectors as registry } from "@/lib/plugins"

export const metadata = { title: "Connections" }

/**
 * Connection = an integration's credentials + the capabilities they grant. One
 * per provider; widgets pick the repositories they read from.
 */
export default async function ConnectionsPage() {
  const [{ connectors }, repos] = await Promise.all([getCatalog(), listRepositories()])
  return (
    <>
      <PageHeader
        title="Connections"
        description="Credentials per integration — one connection serves every repository. Until you add credentials, views show sample data."
      />
      <div className="grid gap-4 p-6 lg:grid-cols-2">
        {connectors.map((c) => {
          const connector = registry.get(c.id)
          const used = repos
            .map((r) => ({ r, params: Object.entries(connector?.bind?.repo?.(r) ?? {}).filter((e): e is [string, string] => !!e[1]) }))
            .filter(({ r, params }) => r.integrations.includes(c.id) || params.length > 0)
          const extras = c.capabilities.filter((x) => !x.endsWith(":read"))
          return (
            <Card key={c.id} id={c.id} className="scroll-mt-6">
              <CardHeader>
                <CardTitle className="flex items-center justify-between">
                  {c.name} <ConnectorStatusBadge status={c.status} />
                </CardTitle>
                <CardDescription>{c.description}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground uppercase">Capabilities</div>
                  <Capabilities caps={c.capabilities} />
                  {extras.length > 0 && c.status !== "connected" && (
                    <p className="text-xs text-muted-foreground">Write capabilities are only granted while connected.</p>
                  )}
                </div>
                <div>
                  <div className="mb-1 text-xs font-medium text-muted-foreground uppercase">Resources</div>
                  <ul className="space-y-1 text-sm">
                    {c.resources.map((r) => (
                      <li key={r.id}>
                        <a href={`/api/data/${c.id}/${r.id}`} className="font-mono hover:underline">{r.id}</a>
                        <span className="text-muted-foreground"> → {r.entity}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                {used.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-muted-foreground uppercase">Repositories</div>
                    <ul className="space-y-1 text-sm">
                      {used.map(({ r, params }) => (
                        <li key={r.id} className="flex flex-wrap items-center gap-2">
                          <Link href={`/repositories#${encodeURIComponent(r.id)}`}><RepoSources repos={[r]} /></Link>
                          {params.map(([k, v]) => <code key={k} className="text-xs text-muted-foreground">{k}: {v}</code>)}
                          {!params.length && <span className="text-xs text-warning">no identifiers — set params in the view</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <CredentialsForm connector={c} />
              </CardContent>
            </Card>
          )
        })}
      </div>
    </>
  )
}
