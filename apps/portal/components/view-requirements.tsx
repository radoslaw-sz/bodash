import Link from "next/link"
import { CircleDashed, PlugZap } from "lucide-react"
import { Badge } from "@bodash/ui/components/badge"
import { cn } from "@bodash/ui/lib/utils"
import { CredentialsForm } from "@/components/credentials-form"
import type { ViewRequirement } from "@/lib/gateway"

/** Compact "needs" line for lists: one chip per required integration, connected or not. */
export function RequirementChips({ requirements, className }: { requirements: ViewRequirement[]; className?: string }) {
  if (!requirements.length) return null
  return (
    <span className={cn("flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground", className)}>
      <span>Needs</span>
      {requirements.map(({ connector, connected }) => (
        <Badge
          key={connector.id}
          variant="outline"
          title={connected ? `${connector.name} is connected — live data` : `${connector.name} is not connected yet — sample data until you connect it`}
          className={cn("gap-1 font-normal", connected ? "border-transparent bg-success/10 text-success" : "border-dashed text-muted-foreground")}
        >
          {connected ? <PlugZap data-icon="inline-start" /> : <CircleDashed data-icon="inline-start" />}
          {connector.name}
        </Badge>
      ))}
    </span>
  )
}

/**
 * Integrations a view needs that are not connected yet, each with an inline
 * connect form — so an integration can be set up before adding a view or any
 * time after. Renders nothing once everything is connected.
 */
export function ViewRequirements({ requirements }: { requirements: ViewRequirement[] }) {
  const missing = requirements.filter((r) => !r.connected)
  if (!missing.length) return null
  const names = missing.map((r) => r.connector.name).join(", ")
  return (
    <section className="space-y-3 bg-muted p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold">Sample data: {names} {missing.length === 1 ? "is" : "are"} not connected</p>
          <p className="text-muted-foreground">
            The view switches to your data as soon as you save credentials. They stay in BoDash and never reach the AI.
          </p>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {missing.map(({ connector }) => (
          <details key={connector.id} className="group/connect rounded-lg border bg-card" open={missing.length === 1}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
              Connect {connector.name}
              <span className="text-xs font-normal text-muted-foreground group-open/connect:hidden">Enter credentials</span>
            </summary>
            <div className="border-t p-3">
              <CredentialsForm connector={connector} />
            </div>
          </details>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        <Link className="underline" href="/connectors">All connections</Link>
      </p>
    </section>
  )
}
