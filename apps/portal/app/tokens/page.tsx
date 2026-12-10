import { Badge } from "@bodash/ui/components/badge"
import { Button } from "@bodash/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { PageHeader } from "@/components/page-header"
import { TokenForm } from "@/components/token-form"
import { currentActor } from "@/lib/actor"
import { getTokenStore, getUserStore, roleAtLeast } from "@/lib/auth"
import { portalUrl } from "@/lib/gateway"
import { APP_VERSION } from "@/lib/version"
import { revokeToken } from "./actions"

export const metadata = { title: "API tokens" }
export const dynamic = "force-dynamic"

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "never")

export default async function TokensPage() {
  const tokens = getTokenStore()
  const actor = await currentActor()
  const admin = !!actor && roleAtLeast(actor.role, "admin")
  // Everyone sees their own tokens; an admin sees all, with whose they are.
  const own = actor?.kind === "user" ? actor.id : null
  const list = tokens ? await tokens.list(admin || !own ? {} : { userId: own }) : []
  const owners = new Map((admin ? await getUserStore()?.list() : [])?.map((m) => [m.id, m.name]))
  return (
    <>
      <PageHeader title="API tokens" description={admin ? "For the CLI and MCP clients. Use one per machine with the narrowest scopes. As an admin you see everyone's." : "For the CLI and MCP clients. A token never does more than your role allows."} />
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
                    {admin && <span className="text-xs text-muted-foreground">{t.userId ? (owners.get(t.userId) ?? "removed user") : "instance password"}</span>}
                    {t.scopes.map((s) => <Badge key={s} variant="secondary">{s}</Badge>)}
                    <span className="ml-auto text-xs text-muted-foreground">created {when(t.createdAt)} · last used {when(t.lastUsedAt)}{t.idleTtlDays ? ` · expires after ${t.idleTtlDays} days unused` : " · never expires"}</span>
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
