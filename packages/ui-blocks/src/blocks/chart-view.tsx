"use client"

import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@bodash/ui/components/chart"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"
import { formatText, type Format } from "../formatters"

export interface ChartViewProps {
  type: "bar" | "line" | "area"
  rows: Record<string, unknown>[]
  x: { field: string; format: Format }
  series: { field: string; label: string; color: string }[]
  /** Format of the metric values (y axis, tooltip). */
  valueFormat: Format
  stacked: boolean
  height: number
}

/** Client side of the `chart` block: shadcn ChartContainer + the matching Recharts chart. */
export function ChartView({ type, rows, x, series, valueFormat, stacked, height }: ChartViewProps) {
  // Series keys go into CSS variables (--color-<key>), so they must be plain identifiers.
  const key = (i: number) => `s${i}`
  const config: ChartConfig = Object.fromEntries(series.map((s, i) => [key(i), { label: s.label, color: s.color }]))
  const data = rows.map((r) => Object.fromEntries([["x", r[x.field]], ...series.map((s, i) => [key(i), r[s.field] ?? 0])]))
  const tick = (v: unknown) => formatText(v, x.format)
  const value = (v: unknown) => formatText(v, valueFormat)
  const common = (
    <>
      <CartesianGrid vertical={false} />
      <XAxis dataKey="x" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} tickFormatter={tick} />
      <YAxis tickLine={false} axisLine={false} width={40} allowDecimals={valueFormat !== "number"} tickFormatter={value} />
      <ChartTooltip
        content={
          <ChartTooltipContent
            labelFormatter={(_, payload) => tick(payload?.[0]?.payload?.x)}
            formatter={(v, name) => (
              <div className="flex w-full items-center justify-between gap-3">
                <span className="text-muted-foreground">{config[String(name)]?.label ?? name}</span>
                <span className="font-mono font-medium tabular-nums">{value(v)}</span>
              </div>
            )}
          />
        }
      />
      {series.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
    </>
  )
  const stack = stacked ? "a" : undefined
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
      {type === "line" ? (
        <LineChart data={data} accessibilityLayer>
          {common}
          {series.map((_, i) => (
            <Line key={i} isAnimationActive={false} dataKey={key(i)} type="monotone" stroke={`var(--color-${key(i)})`} strokeWidth={2} dot={false} />
          ))}
        </LineChart>
      ) : type === "area" ? (
        <AreaChart data={data} accessibilityLayer>
          {common}
          {series.map((_, i) => (
            <Area key={i} isAnimationActive={false} dataKey={key(i)} type="monotone" stackId={stack} stroke={`var(--color-${key(i)})`} fill={`var(--color-${key(i)})`} fillOpacity={0.25} />
          ))}
        </AreaChart>
      ) : (
        <BarChart data={data} accessibilityLayer>
          {common}
          {series.map((_, i) => (
            <Bar
              key={i}
              isAnimationActive={false}
              dataKey={key(i)}
              stackId={stack}
              fill={`var(--color-${key(i)})`}
              radius={stacked ? (i === series.length - 1 ? [3, 3, 0, 0] : 0) : [3, 3, 0, 0]}
            />
          ))}
        </BarChart>
      )}
    </ChartContainer>
  )
}
