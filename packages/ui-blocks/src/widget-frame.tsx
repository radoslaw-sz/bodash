import { blockShapes, describeInvalid, type Entity, type FieldMeta, type InvalidData, type Shape, type Widget } from "@bodash/core"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { cn } from "@bodash/ui/lib/utils"
import type { BlockDefinition, BlockEnv, BlockInput } from "./define"

export interface WidgetFrameProps {
  widget: Widget
  block?: BlockDefinition
  data: Entity[]
  /** Shape of the transformed data (list without a transform) and the transform's output rows. */
  shape?: Shape
  rows?: unknown[]
  error?: string
  /** The saved widget no longer fits (e.g. a field it uses is gone) — what to fix. */
  needsUpdate?: string[]
  /** The source had more than one page — passed to the block (stat cards show "30+"). */
  truncated?: boolean
  /** Some records or values did not match the entity kind and were dropped — shown under the block. */
  invalid?: InvalidData
  /** Fields of `rows` (entity kind + transform), for the block's formatters. */
  fields?: FieldMeta[]
  /** e.g. "mock" badge, connector name */
  meta?: React.ReactNode
  /** "compact": no card chrome — inside a dashboard card, which has its own frame. */
  variant?: "full" | "compact"
  /** Sandbox widgets: data per input. */
  inputs?: Record<string, BlockInput>
  env?: BlockEnv
}

const span: Record<number, string> = {
  1: "md:col-span-1", 2: "md:col-span-2", 3: "md:col-span-3", 4: "md:col-span-4",
  5: "md:col-span-5", 6: "md:col-span-6", 7: "md:col-span-7", 8: "md:col-span-8",
  9: "md:col-span-9", 10: "md:col-span-10", 11: "md:col-span-11", 12: "md:col-span-12",
}

/** Inside a dashboard card: spans follow the card's width (container query), not the viewport. */
const cardSpan: Record<number, string> = {
  1: "@xs:col-span-1", 2: "@xs:col-span-2", 3: "@xs:col-span-3", 4: "@xs:col-span-4",
  5: "@xs:col-span-5", 6: "@xs:col-span-6", 7: "@xs:col-span-7", 8: "@xs:col-span-8",
  9: "@xs:col-span-9", 10: "@xs:col-span-10", 11: "@xs:col-span-11", 12: "@xs:col-span-12",
}

function Problem({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md bg-destructive/10 p-3 font-mono text-xs text-destructive">{children}</p>
}

/** Renders one ViewSpec widget: card chrome + block, with validation of props and data. */
export function WidgetFrame({ widget, block, data, shape = "list", rows, error, needsUpdate, truncated, invalid, fields, meta, variant = "full", inputs, env }: WidgetFrameProps) {
  const w = widget.layout?.w ?? block?.manifest.defaultWidth ?? 6
  let body: React.ReactNode

  if (!block) {
    body = <Problem>Unknown block “{widget.block}”</Problem>
  } else if (needsUpdate?.length) {
    body = (
      <Problem>
        Widget needs updating — ask the AI to fix it (get_view → update_view):
        {needsUpdate.map((e) => (
          <span key={e} className="mt-1 block">
            • {e}
          </span>
        ))}
      </Problem>
    )
  } else if (error) {
    body = <Problem>{error}</Problem>
  } else {
    const parsed = block.manifest.props.safeParse(widget.props ?? {})
    const accepts = block.manifest.accepts
    const wrongKind = accepts !== "any" && data.find((e) => !accepts.includes(e.kind))
    if (!parsed.success) body = <Problem>Widget needs updating — invalid props: {parsed.error.message}</Problem>
    else if (!blockShapes(block.manifest).includes(shape))
      body = <Problem>Widget needs updating — block “{block.manifest.id}” renders {blockShapes(block.manifest).join(" / ")} data, its source produces {shape}</Problem>
    else if (wrongKind) body = <Problem>Block “{block.manifest.id}” does not accept “{wrongKind.kind}” entities</Problem>
    else {
      // A filter over the newest page only: the rows shown are not every match — say so where it is read, not only in a tooltip.
      // (KPIs already show "N+".)
      const kpi = block.manifest.id === "stat" || block.manifest.id === "stat-row"
      const partial = truncated && !kpi && shape !== "series" && !widget.source?.range && !!widget.source?.transform?.where?.length
      body = (
        <>
          <block.Component
            widget={widget}
            data={data}
            shape={shape}
            rows={(rows ?? data) as Record<string, unknown>[]}
            fields={fields}
            props={parsed.data}
            truncated={truncated}
            inputs={inputs}
            env={env}
          />
          {partial && (
            <p className="mt-2 text-xs text-muted-foreground">Filtered from the newest items only — there are more. Add a time range to the source for complete results.</p>
          )}
          {invalid && (
            <p className="mt-2 text-xs text-muted-foreground" title={describeInvalid(invalid)}>
              Some data does not match the schema — part of it is not shown.
            </p>
          )}
        </>
      )
    }
  }

  // KPIs carry their own caption: no card header (stat-row keeps one when the widget has a title).
  const id = block?.manifest.id
  const isStat = id === "stat" || (id === "stat-row" && !widget.title)
  if (variant === "compact")
    return (
      <div className={cn("col-span-12 min-w-0", cardSpan[w])}>
        {widget.title && !isStat && <p className="mb-1.5 text-xs font-medium text-muted-foreground">{widget.title}</p>}
        {body}
      </div>
    )
  return (
    <Card className={cn("col-span-12 min-w-0", span[w])} size={isStat ? "sm" : "default"}>
      {!isStat && (
        <CardHeader>
          <CardTitle>{widget.title ?? block?.manifest.title ?? widget.block}</CardTitle>
          {meta && <CardAction>{meta}</CardAction>}
        </CardHeader>
      )}
      <CardContent>{body}</CardContent>
    </Card>
  )
}
