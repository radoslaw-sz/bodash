import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@devportal/ui/components/card"
import { CredentialsForm } from "@/components/credentials-form"
import { PageHeader } from "@/components/page-header"
import { ConnectorStatusBadge } from "@/components/status-badge"
import { getCatalog } from "@/lib/gateway"

export default async function ConnectorsPage() {
  const { connectors } = await getCatalog()
  return (
    <>
      <PageHeader title="Connectors" description="Plugins that bring data into the Portal. Connected connectors call the live API; until you add credentials they serve mock data." />
      <div className="grid gap-4 p-6 lg:grid-cols-2">
        {connectors.map((c) => (
          <Card key={c.id} id={c.id} className="scroll-mt-6">
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                {c.name} <ConnectorStatusBadge status={c.status} />
              </CardTitle>
              <CardDescription>{c.description}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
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
              <CredentialsForm connector={c} />
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  )
}
