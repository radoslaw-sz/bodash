import Link from "next/link"
import { Badge } from "@devportal/ui/components/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@devportal/ui/components/card"
import { PageHeader } from "@/components/page-header"
import { getCatalog, listPrompts } from "@/lib/gateway"

export default async function CatalogPage() {
  const { blocks } = await getCatalog()
  return (
    <>
      <PageHeader title="Catalog" description="What an AI agent sees through list_catalog: blocks and prompts." />
      <div className="space-y-8 p-6">
        <section>
          <h2 className="mb-3 text-sm font-medium text-muted-foreground">Blocks</h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {blocks.map((b) => (
              <Card key={b.id} size="sm">
                <CardHeader>
                  <CardTitle className="font-mono">{b.id}</CardTitle>
                  <CardDescription>{b.description}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="flex flex-wrap gap-1">
                    {(b.accepts === "any" ? ["any"] : b.accepts.length ? b.accepts : ["no data"]).map((a) => (
                      <Badge key={a} variant="secondary">{a}</Badge>
                    ))}
                  </div>
                  <pre className="max-h-40 overflow-auto rounded bg-muted p-2 text-[11px]">{JSON.stringify(b.propsSchema, null, 2)}</pre>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
        <section>
          <h2 className="mb-3 text-sm font-medium text-muted-foreground">Prompts</h2>
          <ul className="space-y-1 text-sm">
            {listPrompts().map((p) => (
              <li key={p.name}>
                <Link href={`/api/prompts/${p.name}`} className="font-mono hover:underline">{p.name}</Link>
                <span className="text-muted-foreground"> — {p.description}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  )
}
