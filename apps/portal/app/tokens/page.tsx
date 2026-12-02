import { Badge } from "@bodash/ui/components/badge"
import { Button } from "@bodash/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { PageHeader } from "@/components/page-header"
import { TokenForm } from "@/components/token-form"
import { getTokenStore } from "@/lib/auth"
import { portalUrl } from "@/lib/gateway"
import { APP_VERSION } from "@/lib/version"
import { revokeToken } from "./actions"

export const metadata = { title: "Tokens" }
export const dynamic = "force-dynamic"

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "never")

export default async function TokensPage() {
  const tokens = getTokenStore()
  const list = tokens ? await tokens.list() : []
  return (
    <>
      <PageHeader title="Tokens" description="API tokens for the CLI and MCP clients: one per machine, narrow scopes, revocable at once. The admin password is only for this UI." />
      <div className="space-y-6 p-6">
        {!tokens ? (
          <p className="text-sm text-muted-foreground">API tokens are stored in Postgres — set <code>BODASH_DATABASE_URL</code>. Without it (development) the API is open.</p>
        ) : (
          <>
            <Card>
              <CardHeader>
                <CardTitle>New token</CardTitle>
                <CardDescription>Shown once. Only its hash is kept.</CardDescription>
              </CardHeader>
              <CardContent>
                <TokenForm url={portalUrl()} version={APP_VERSION} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Tokens</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {!list.length && <p className="text-muted-foreground">No tokens yet.</p>}
                {list.map((t) => (
                  <form key={t.id} action={revokeToken} className="flex flex-wrap items-center gap-3 border-b py-2 last:border-0">
                    <input type="hidden" name="id" value={t.id} />
                    <span className="font-medium">{t.name}</span>
                    {t.scopes.map((s) => <Badge key={s} variant="secondary">{s}</Badge>)}
                    <span className="ml-auto text-xs text-muted-foreground">created {when(t.createdAt)} · last used {when(t.lastUsedAt)}</span>
                    {t.revokedAt ? <Badge variant="outline">revoked {when(t.revokedAt)}</Badge> : <Button size="sm" variant="outline">Revoke</Button>}
                  </form>
                ))}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </>
  )
}
