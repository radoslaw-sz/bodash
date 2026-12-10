import { repoParams } from "@bodash/core"
import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { Capabilities } from "@/components/capabilities"
import { RemoveConnectionButton, RepoConnectionSelect } from "@/components/connection-controls"
import { CredentialsForm } from "@/components/credentials-form"
import { PageHeader } from "@/components/page-header"
import { RepoSources } from "@/components/repo-identity"
import { ConnectorStatusBadge } from "@/components/status-badge"
import { connectionsOverview, getCatalog, listRepositories } from "@/lib/gateway"
import { connectors as registry } from "@/lib/plugins"
import { connectionsReadOnly } from "@/lib/store"
import { canAdmin } from "@/lib/permissions"

export const metadata = { title: "Connections" }

/**
 * Connection = an account of an integration: its credentials + the capabilities
 * they grant. Several per integration (work / personal, teams); each repository
 * reads through one of them — the primary account unless you pick another.
 */
export default async function ConnectionsPage() {
  const [{ connectors }, repos, overview, admin] = await Promise.all([getCatalog(), listRepositories(), connectionsOverview(), canAdmin()])
  // Managed by env, or not yours to change: no edit, add or remove controls.
  const readOnly = !!connectionsReadOnly() || !admin
  return (
    <>
      <PageHeader title="Integrations" section="integrations" />
      <p className="max-w-3xl px-6 pt-6 text-sm text-muted-foreground">
        Accounts per integration. Add several (work, personal, teams) and pick which one reads each repository.
      </p>
      <div className="grid gap-4 p-6 lg:grid-cols-2">
        {connectors.map((c) => {
          const connector = registry.get(c.id)
          const used = repos
            .map((r) => ({ r, params: Object.entries(connector ? repoParams(connector, r) : {}) }))
            .filter(({ r, params }) => r.integrations.includes(c.id) || params.length > 0)
          const extras = c.capabilities.filter((x) => !x.endsWith(":read"))
          const accounts = overview.accounts(c.id)
          const primary = overview.primary(c.id)
          const labelOf = (id: string) => accounts.find((a) => a.id === id)?.label ?? id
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
                  <div className="text-xs font-medium text-muted-foreground">Capabilities</div>
                  <Capabilities caps={c.capabilities} />
                  {extras.length > 0 && c.status !== "connected" && (
                    <p className="text-xs text-muted-foreground">Write capabilities are only granted while connected.</p>
                  )}
                </div>
                <div>
                  <div className="mb-1 text-xs font-medium text-muted-foreground">Resources</div>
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
                    <div className="text-xs font-medium text-muted-foreground">Repositories</div>
                    <ul className="space-y-1 text-sm">
                      {used.map(({ r, params }) => (
                        <li key={r.id} className="flex flex-wrap items-center gap-2">
                          <Link href={`/repositories#${encodeURIComponent(r.id)}`}><RepoSources repos={[r]} /></Link>
                          {params.map(([k, v]) => <code key={k} className="text-xs text-muted-foreground">{k}: {v}</code>)}
                          {!params.length && <span className="text-xs text-warning">no identifiers — set params in the view</span>}
                          {admin && accounts.length > 1 && r.bindings[c.id] && (
                            <span className="ml-auto">
                              <RepoConnectionSelect
                                repoId={r.id}
                                connectorId={c.id}
                                value={r.bindings[c.id]!.connection}
                                picked={overview.picked(r.id, c.id)}
                                primary={primary}
                                options={accounts.map((a) => ({ id: a.id, label: a.label }))}
                              />
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {accounts.length ? (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-muted-foreground">Accounts</div>
                    <ul className="divide-y rounded-lg border text-sm">
                      {accounts.map((a) => (
                        <li key={a.id}>
                          <details className="group/acc">
                            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 hover:bg-muted/40">
                              <span className="font-medium">{a.label}</span>
                              <code className="text-xs text-muted-foreground">{a.id}</code>
                              {a.id === primary && accounts.length > 1 && <span className="text-xs text-muted-foreground">primary</span>}
                              <span className="ml-auto text-xs text-muted-foreground">
                                {a.repos.length} {a.repos.length === 1 ? "repository" : "repositories"}
                              </span>
                              <span className="text-xs text-muted-foreground underline group-open/acc:hidden">{readOnly ? "Details" : "Edit"}</span>
                              {!readOnly && (
                                <RemoveConnectionButton
                                  id={a.id}
                                  label={a.label}
                                  repos={a.repos.length}
                                  fallback={accounts.length > 1 ? labelOf(accounts.find((x) => x.id !== a.id && x.id === primary)?.id ?? accounts.find((x) => x.id !== a.id)!.id) : undefined}
                                />
                              )}
                            </summary>
                            <div className="border-t px-3 py-3">
                              <CredentialsForm connector={c} connection={{ id: a.id, name: a.name }} values={a.values} />
                            </div>
                          </details>
                        </li>
                      ))}
                    </ul>
                    {!readOnly && (
                      <details className="group/add pt-1">
                        <summary className="cursor-pointer list-none text-sm text-muted-foreground hover:text-foreground">+ Add another {c.name} account</summary>
                        <div className="mt-3 rounded-lg border px-3 py-3">
                          <CredentialsForm connector={c} addAccount />
                        </div>
                      </details>
                    )}
                  </div>
                ) : (
                  <CredentialsForm connector={c} />
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>
    </>
  )
}
