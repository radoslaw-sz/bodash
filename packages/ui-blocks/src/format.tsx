import { cn } from "@devportal/ui/lib/utils"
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
  success: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  danger: "bg-red-500/10 text-red-700 dark:text-red-400",
  warning: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  info: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
}

const dotClass: Record<Tone, string> = {
  neutral: "bg-muted-foreground/50",
  success: "bg-emerald-500",
  danger: "bg-red-500",
  warning: "bg-amber-500 animate-pulse",
  info: "bg-sky-500",
}

const STATUS_TONE: Record<string, Tone> = {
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
}

export const toneOf = (status: string): Tone => STATUS_TONE[status] ?? "neutral"

export function StatusPill({ status, className }: { status: string; className?: string }) {
  const tone = toneOf(status)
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
