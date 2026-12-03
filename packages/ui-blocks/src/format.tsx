import { cn } from "@bodash/ui/lib/utils"
import type { ReactNode } from "react"

export function timeAgo(iso: string): string {
  const sec = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (sec < 60) return "just now"
  const min = Math.round(sec / 60)
  if (min < 60) return `${min}m ago`
  const h = Math.round(min / 60)
  if (h < 48) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

export function duration(sec?: number): string {
  if (sec == null) return "—"
  const m = Math.floor(sec / 60)
  return m ? `${m}m ${sec % 60}s` : `${sec}s`
}

export type Tone = "neutral" | "success" | "danger" | "warning" | "info"

const toneClass: Record<Tone, string> = {
  neutral: "bg-muted text-muted-foreground",
  success: "bg-success/10 text-success",
  danger: "bg-destructive/10 text-destructive",
  warning: "bg-warning/10 text-warning",
  info: "bg-info/10 text-info",
}

const dotClass: Record<Tone, string> = {
  neutral: "bg-muted-foreground/50",
  success: "bg-success",
  danger: "bg-destructive",
  warning: "bg-warning animate-pulse",
  info: "bg-info",
}

/** Tone of the usual status values of every entity kind (`badge`, `StatusPill`) — a test keeps it complete. */
export const STATUS_TONE: Record<string, Tone> = {
  success: "success",
  ready: "success",
  passing: "success",
  merged: "info",
  open: "success",
  failure: "danger",
  failing: "danger",
  error: "danger",
  in_progress: "warning",
  building: "warning",
  queued: "warning",
  pending: "warning",
  draft: "neutral",
  closed: "neutral",
  cancelled: "neutral",
  canceled: "neutral",
  // errors (status, level)
  unresolved: "danger",
  resolved: "success",
  ignored: "neutral",
  fatal: "danger",
  warning: "warning",
  info: "info",
  // monitors
  up: "success",
  down: "danger",
  degraded: "warning",
  paused: "neutral",
}

export const toneOf = (status: string): Tone => STATUS_TONE[status] ?? "neutral"

export function StatusPill({ status, tone: toneProp, className }: { status: string; tone?: Tone; className?: string }) {
  const tone = toneProp ?? toneOf(status)
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", toneClass[tone], className)}>
      <span className={cn("size-1.5 rounded-full", dotClass[tone])} />
      {status.replace("_", " ")}
    </span>
  )
}

export function Ref({ children }: { children: ReactNode }) {
  return <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{children}</code>
}

export function Empty({ children = "No data" }: { children?: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>
}

export const limitSchemaDescription = "Max number of rows to show"
