import { Badge } from "@devportal/ui/components/badge"

export type BadgeStatus = "connected" | "mock" | "available" | "proposed" | "unsupported"

export function ConnectorStatusBadge({ status }: { status: BadgeStatus }) {
  switch (status) {
    case "connected":
      return <Badge className="bg-signal/15 text-signal-foreground">connected</Badge>
    case "proposed":
      return <Badge className="bg-info/10 text-info">proposed</Badge>
    case "unsupported":
      return <Badge variant="outline">no connector yet</Badge>
    case "available":
      return <Badge variant="secondary">available · mock data</Badge>
    default:
      return <Badge variant="secondary">mock data</Badge>
  }
}
