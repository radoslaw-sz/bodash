import { Badge } from "@devportal/ui/components/badge"

export type BadgeStatus = "connected" | "mock" | "available" | "proposed" | "unsupported"

export function ConnectorStatusBadge({ status }: { status: BadgeStatus }) {
  switch (status) {
    case "connected":
      return <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">connected</Badge>
    case "proposed":
      return <Badge className="bg-sky-500/10 text-sky-700 dark:text-sky-400">proposed</Badge>
    case "unsupported":
      return <Badge variant="outline">no connector yet</Badge>
    case "available":
      return <Badge variant="secondary">available · mock data</Badge>
    default:
      return <Badge variant="secondary">mock data</Badge>
  }
}
