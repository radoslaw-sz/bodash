import { Badge } from "@devportal/ui/components/badge"
import { cn } from "@devportal/ui/lib/utils"
import { CircleDashed, Lightbulb, Plug, PlugZap, SignalHigh, SignalLow, SignalMedium } from "lucide-react"
import type { ComponentType } from "react"

export type BadgeStatus = "connected" | "mock" | "available" | "proposed" | "unsupported"

const STYLES: Record<BadgeStatus, { label: string; title: string; className: string; Icon?: ComponentType<{ className?: string }> }> = {
  connected: {
    label: "connected",
    title: "Credentials saved — widgets show live data",
    className: "bg-signal/15 text-signal-foreground",
    Icon: PlugZap,
  },
  available: {
    label: "available",
    title: "Connector exists — add credentials to see live data",
    className: "bg-success/10 text-success",
    Icon: Plug,
  },
  mock: {
    label: "mock data",
    title: "No credentials yet — widgets show sample data",
    className: "border-dashed border-border text-muted-foreground",
    Icon: CircleDashed,
  },
  proposed: {
    label: "proposed",
    title: "No connector yet — a spec was proposed (build-connector prompt)",
    className: "bg-info/10 text-info",
    Icon: Lightbulb,
  },
  unsupported: {
    label: "no connector yet",
    title: "No connector and no proposal yet",
    className: "border-border text-muted-foreground",
  },
}

export function ConnectorStatusBadge({ status }: { status: BadgeStatus }) {
  const { label, title, className, Icon } = STYLES[status]
  return (
    <Badge variant="outline" title={title} className={cn("gap-1", status !== "mock" && status !== "unsupported" && "border-transparent", className)}>
      {Icon && <Icon data-icon="inline-start" />}
      {label}
    </Badge>
  )
}

const CONFIDENCE: Record<"high" | "medium" | "low", { className: string; Icon: ComponentType<{ className?: string }> }> = {
  high: { className: "text-success", Icon: SignalHigh },
  medium: { className: "text-warning", Icon: SignalMedium },
  low: { className: "text-muted-foreground", Icon: SignalLow },
}

/** How sure the scan is that the integration is in use. */
export function ConfidenceBadge({ confidence }: { confidence: "high" | "medium" | "low" }) {
  const { className, Icon } = CONFIDENCE[confidence]
  return (
    <Badge variant="outline" title={`Scan confidence: ${confidence}`} className="gap-1 font-normal text-muted-foreground">
      <Icon data-icon="inline-start" className={className} />
      {confidence} confidence
    </Badge>
  )
}
