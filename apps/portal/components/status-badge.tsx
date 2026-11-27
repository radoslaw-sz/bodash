import { Badge } from "@devportal/ui/components/badge"

export function ConnectorStatusBadge({ status }: { status: "connected" | "mock" | "unsupported" }) {
  if (status === "connected") return <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">connected</Badge>
  if (status === "unsupported") return <Badge variant="outline">no connector yet</Badge>
  return <Badge variant="secondary">mock data</Badge>
}
