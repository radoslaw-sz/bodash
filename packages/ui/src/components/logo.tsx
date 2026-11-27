import { cn } from "@devportal/ui/lib/utils"

/**
 * Switchboard mark: three inputs (agent, connectors, config) patched into one port.
 * Light: ink tile with amber traces. Dark: amber tile with ink traces.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 26 26" aria-hidden="true" className={cn("size-7 shrink-0", className)}>
      <rect width="26" height="26" rx="6" className="fill-primary dark:fill-signal" />
      <g className="text-signal dark:text-primary-foreground">
        <g stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round">
          <path d="M7 7.5C12 7.5 12 13 18 13" />
          <path d="M7 13H18" />
          <path d="M7 18.5C12 18.5 12 13 18 13" />
        </g>
        <g fill="currentColor">
          <circle cx="7" cy="7.5" r="1.8" />
          <circle cx="7" cy="13" r="1.8" />
          <circle cx="7" cy="18.5" r="1.8" />
          <circle cx="19" cy="13" r="2.6" />
        </g>
      </g>
    </svg>
  )
}

export function Logo({ className, tagline }: { className?: string; tagline?: string }) {
  return (
    <span className={cn("flex items-center gap-2", className)}>
      <LogoMark />
      <span className="leading-tight">
        <span className="block text-sm font-semibold tracking-tight">DevPortal</span>
        {tagline && <span className="block text-xs text-muted-foreground">{tagline}</span>}
      </span>
    </span>
  )
}
