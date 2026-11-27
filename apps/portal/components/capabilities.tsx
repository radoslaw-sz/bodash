import { Badge } from "@devportal/ui/components/badge"
import { cn } from "@devportal/ui/lib/utils"

/** Provider-neutral capabilities ('pull-request:read') as compact chips. */
export function Capabilities({ caps, className }: { caps: string[]; className?: string }) {
  if (!caps.length) return null
  return (
    <span className={cn("flex flex-wrap gap-1", className)}>
      {caps.map((c) => (
        <Badge key={c} variant="outline" className={cn("font-mono text-[10px] font-normal", c.endsWith(":read") ? "text-muted-foreground" : "text-warning")}>
          {c}
        </Badge>
      ))}
    </span>
  )
}
