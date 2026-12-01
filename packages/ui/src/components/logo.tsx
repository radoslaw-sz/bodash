import { cn } from "@bodash/ui/lib/utils"

/**
 * BoDash mark: dashboard cards in a tile, one of them in the signal colour.
 * The tile follows the theme (ink in light, paper in dark); the corner radius follows --radius.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 26 26" aria-hidden="true" className={cn("size-7 shrink-0", className)}>
      <rect width="26" height="26" style={{ rx: "calc(var(--radius) * 0.6)" }} className="fill-primary" />
      <rect x="4" y="4" width="9" height="18" className="fill-primary-foreground" />
      <rect x="15" y="4" width="7" height="8" className="fill-signal" />
      <rect x="15" y="14" width="7" height="8" className="fill-primary-foreground" />
    </svg>
  )
}

export function Logo({ className, tagline }: { className?: string; tagline?: string }) {
  return (
    <span className={cn("flex items-center gap-2", className)}>
      <LogoMark />
      <span className="leading-tight">
        <span className="block text-sm font-semibold tracking-tight">BoDash</span>
        {tagline && <span className="block text-xs text-muted-foreground">{tagline}</span>}
      </span>
    </span>
  )
}
