import { createContext, useContext } from "react"

/**
 * The module sandbox blocks import as `@bodash/sandbox`: the bridge to the
 * Portal (`usePortal`) and small formatters. Runs inside the frame.
 */

export type Theme = "light" | "dark"
export type Shape = "list" | "grouped" | "series"
export type Row = Record<string, unknown>

/** One data input of a block, as the Portal fetched and transformed it. */
export interface Input {
  rows: Row[]
  shape: Shape
  /** The source had more data than was fetched (counts are lower bounds). */
  truncated?: boolean
  warnings?: string[]
}

/** Props every sandbox block component receives. */
export interface BlockProps<P = Record<string, unknown>> {
  props: P
  inputs: Record<string, Input>
  theme: Theme
}

export interface Range {
  last?: string
  since?: string
  until?: string
  field?: string
}

export interface Portal {
  theme: Theme
  /**
   * Fetch one of this widget's declared inputs again with another range
   * (at most 90 days). Only the widget's own inputs can be queried.
   */
  query(input: string, opts: { range: Range }): Promise<Input>
}

export const PortalContext = createContext<Portal | null>(null)

export function usePortal(): Portal {
  const portal = useContext(PortalContext)
  if (!portal) throw new Error("usePortal() is only available inside a sandbox block")
  return portal
}

// ── Formatters ─────────────────────────────────────────────────────────────

export function timeAgo(iso: string): string {
  const sec = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (sec < 60) return "just now"
  const min = Math.round(sec / 60)
  if (min < 60) return `${min}m ago`
  const h = Math.round(min / 60)
  if (h < 48) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

export function duration(sec?: number | null): string {
  if (sec == null) return "—"
  const m = Math.floor(sec / 60)
  return m ? `${m}m ${Math.round(sec % 60)}s` : `${Math.round(sec)}s`
}

export const formatNumber = (n: number) => new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(n)
export const formatDate = (iso: string) => new Date(iso).toLocaleDateString("en", { month: "short", day: "numeric" })

/** Semantic colours (CSS values) that follow the theme. */
export const tones = {
  neutral: "var(--muted-foreground)",
  success: "var(--success)",
  danger: "var(--destructive)",
  warning: "var(--warning)",
  info: "var(--info)",
} as const

/** Chart palette: `chartColor(0)` … follows the theme (5 colours, then repeats). */
export const chartColor = (i: number) => `var(--chart-${(i % 5) + 1})`
