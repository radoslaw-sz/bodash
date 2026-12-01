"use client"

import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@bodash/ui/components/chart"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, Pie, PieChart, RadialBar, RadialBarChart, XAxis, YAxis } from "recharts"
import { Skeleton } from "@bodash/ui/components/skeleton"
import { useEffect, useState } from "react"
import { formatText, type Format } from "../formatters"

export interface ChartViewProps {
  type: "bar" | "line" | "area" | "pie" | "radial"
  rows: Record<string, unknown>[]
  x: { field: string; format: Format }
  series: { field: string; label: string; color: string }[]
  /** Format of the metric values (y axis, tooltip). */
  valueFormat: Format
  stacked: boolean
  height: number
  /** pie / radial: one colour per category (x value), in row order. */
  categoryColors?: string[]
}

/** Pie / radial: one slice per row (category = x), sized by the first series. */
function CategoryChart({ type, rows, x, series, valueFormat, height, categoryColors = [] }: ChartViewProps) {
  // Recharts draws polar charts only in the browser: hold the space with a placeholder until then, so the card does not jump.
  const [mounted, setMounted] = useState(false)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- one render after mount, on purpose (see above)
  useEffect(() => setMounted(true), [])
  if (!mounted)
    return (
      <div className="flex w-full items-center justify-center" style={{ height }} aria-busy="true">
        <Skeleton className="aspect-square h-3/4 rounded-full" />
      </div>
    )
  const metric = series[0]!
  const key = (i: number) => `c${i}`
  const config: ChartConfig = Object.fromEntries(rows.map((r, i) => [key(i), { label: formatText(r[x.field], x.format), color: categoryColors[i] }]))
  const data = rows.map((r, i) => ({ category: key(i), value: Number(r[metric.field]) || 0, fill: `var(--color-${key(i)})` }))
  const tooltip = (
    <ChartTooltip
      content={
        <ChartTooltipContent
          nameKey="category"
          hideLabel
          formatter={(v, name) => (
            <div className="flex w-full items-center justify-between gap-3">
              <span className="text-muted-foreground">{config[String(name)]?.label ?? name}</span>
              <span className="font-mono font-medium tabular-nums">{formatText(v, valueFormat)}</span>
            </div>
          )}
        />
      }
    />
  )
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
      {type === "pie" ? (
        <PieChart accessibilityLayer>
          {tooltip}
          <Pie isAnimationActive={false} data={data} dataKey="value" nameKey="category" innerRadius="55%" strokeWidth={2} />
          <ChartLegend content={<ChartLegendContent nameKey="category" />} />
        </PieChart>
      ) : (
        <RadialBarChart data={data} innerRadius="30%" outerRadius="100%" accessibilityLayer>
          {tooltip}
          <RadialBar isAnimationActive={false} dataKey="value" background cornerRadius={4} />
          <ChartLegend content={<ChartLegendContent nameKey="category" />} />
        </RadialBarChart>
      )}
    </ChartContainer>
  )
}

/** Client side of the `chart` block: shadcn ChartContainer + the matching Recharts chart. */
export function ChartView(props: ChartViewProps) {
  const { type, rows, x, series, valueFormat, stacked, height } = props
  if (type === "pie" || type === "radial") return <CategoryChart {...props} />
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
