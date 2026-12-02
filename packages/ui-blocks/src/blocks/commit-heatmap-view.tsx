"use client"

import { Fragment, useMemo, useState } from "react"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@bodash/ui/components/tooltip"
import { cn } from "@bodash/ui/lib/utils"
import { useInputQuery } from "../use-input-query"

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
export interface CommitHeatmapViewProps {
  /** Values of the time field of every row (the server passes only these). */
  times: unknown[]
  truncated?: boolean
  timeField: string
  range: string
  /** Ranges the picker offers (defined in the block, see commit-heatmap.block.tsx). */
  ranges: readonly string[]
  viewId?: string
  widgetId: string
}

/**
 * The 7 × 24 grid (weekday × UTC hour) and the 7d / 30d / 90d picker, which
 * re-reads the widget's own input through useInputQuery. Outside a saved
 * view the picker is shown but disabled.
 */
export function CommitHeatmapView({ times: initial, truncated: initialTruncated, timeField, range: initialRange, ranges, viewId, widgetId }: CommitHeatmapViewProps) {
  const { query, enabled } = useInputQuery({ viewId, widgetId })
  const [range, setRange] = useState(initialRange)
  const [data, setData] = useState({ times: initial, truncated: initialTruncated })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pick = async (last: string) => {
    setRange(last)
    setLoading(true)
    setError(null)
    try {
      const r = await query("main", { range: { last } })
      setData({ times: r.rows.map((row) => (row as Record<string, unknown>)[timeField]), truncated: r.truncated })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  const grid = useMemo(() => {
    const g = DAYS.map(() => Array(24).fill(0) as number[])
    for (const v of data.times) {
      const t = new Date(String(v))
      if (!Number.isNaN(t.getTime())) g[(t.getUTCDay() + 6) % 7]![t.getUTCHours()]!++
    }
    return g
  }, [data.times])
  const max = Math.max(1, ...grid.flat())

  return (
    <TooltipProvider>
      <div className="space-y-2">
        <div className="flex items-center gap-1">
          {ranges.map((r) => (
            <button
              key={r}
              type="button"
              disabled={!enabled || loading}
              onClick={() => pick(r)}
              className={cn(
                "rounded-md border px-2 py-0.5 text-xs disabled:cursor-default",
                r === range ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:bg-muted",
              )}
            >
              {r}
            </button>
          ))}
          {loading && <span className="ml-2 text-xs text-muted-foreground">loading…</span>}
          {error && <span className="ml-2 text-xs text-destructive">{error}</span>}
        </div>
        <div className={cn("grid grid-cols-[2.5rem_repeat(24,minmax(0,1fr))] gap-0.5 text-[10px] text-muted-foreground", loading && "opacity-50")}>
          <span />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="text-center">
              {h % 3 === 0 ? h : ""}
            </span>
          ))}
          {grid.map((hours, d) => (
            <Fragment key={d}>
              <span className="flex items-center">{DAYS[d]}</span>
              {hours.map((n, h) => (
                <Tooltip key={h}>
                  <TooltipTrigger asChild>
                    <span
                      className="aspect-square rounded-sm"
                      style={{ background: n ? `color-mix(in oklab, var(--chart-1) ${Math.round(15 + (85 * n) / max)}%, transparent)` : "var(--muted)" }}
                    />
                  </TooltipTrigger>
                  <TooltipContent>
                    {DAYS[d]} {h}:00 UTC — {n} commit{n === 1 ? "" : "s"}
                  </TooltipContent>
                </Tooltip>
              ))}
            </Fragment>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {data.times.length}
          {data.truncated ? "+" : ""} commits in the last {range} · hours in UTC
        </p>
      </div>
    </TooltipProvider>
  )
}
