import { Badge } from "@bodash/ui/components/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { extensionReport } from "@/lib/plugins"

/** Setup: the customer's own extensions built into this image, and why one is switched off. Nothing without extensions. */
export function ExtensionsCard() {
  if (!extensionReport.length) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Extensions</CardTitle>
        <CardDescription>Your own connectors and blocks, built into this image. One that does not fit this version is switched off here; the views that use it say so.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {extensionReport.map((r) => (
          <div key={r.namespace} className="flex flex-wrap items-center gap-2 border-b py-2 last:border-0">
            <span className="font-mono">{r.namespace}</span>
            <Badge variant={r.status === "active" ? "secondary" : "destructive"}>{r.status === "active" ? "active" : "switched off"}</Badge>
            <span className="text-xs text-muted-foreground">SDK {r.sdk} · {r.connectors.length} connector(s) · {r.blocks.length} block(s)</span>
            {r.reason && <p className="w-full text-destructive">{r.reason}</p>}
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
