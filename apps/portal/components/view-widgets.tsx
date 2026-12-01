import { EyeOff, TriangleAlert } from "lucide-react"
import { Badge } from "@bodash/ui/components/badge"
import { WidgetFrame } from "@bodash/ui-blocks"
import { Freshness } from "@/components/freshness"
import type { ResolvedWidget } from "@/lib/gateway"
import { blocks, connectors } from "@/lib/plugins"
import { sandboxEnv } from "@/lib/sandbox"

/**
 * The 12-column widget grid of a view. Widgets on unconnected integrations are
 * marked as sample data; widgets whose required capabilities nothing connected
 * provides (e.g. write actions on a read-only connection) are hidden.
 */
export function ViewWidgets({ resolved, viewId }: { resolved: ResolvedWidget[]; viewId?: string }) {
  const hidden = resolved.filter((r) => r.missing?.length)
  const env = { viewId, sandbox: sandboxEnv() }
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-12 gap-4">
        {resolved
          .filter((r) => !r.missing?.length)
          .map(({ widget, data, shape, rows, recordCount, fetchedAt, stale, error, needsUpdate, truncated, mode, repos, warnings, inputs }) => {
            const connector = widget.source && connectors.get(widget.source.connector)
            const from = repos?.map((r) => r.name).join(", ")
            return (
              <WidgetFrame
                key={widget.id}
                widget={widget}
                block={blocks.get(widget.block)}
                data={data}
                shape={shape}
                rows={rows}
                error={error}
                needsUpdate={needsUpdate}
                truncated={truncated}
                inputs={inputs}
                env={env}
                meta={
                  connector && (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground" title={from ? `From ${from}` : undefined}>
                      {connector.manifest.name}
                      {repos && repos.length > 1 && <Badge variant="outline" className="text-[10px] font-normal">{repos.length} repos</Badge>}
                      {repos?.length === 1 && <span className="font-mono text-[10px]">{repos[0]!.name}</span>}
                      {widget.source?.transform && recordCount !== undefined && (
                        <span className="text-[10px] tabular-nums" title="Records the transform was computed over">
                          {recordCount}
                          {truncated ? "+" : ""} records
                        </span>
                      )}
                      <Freshness fetchedAt={fetchedAt} stale={stale} />
                      {warnings && warnings.length > 0 && (
                        <span title={warnings.map((w) => w.message).join("\n")} aria-label={warnings.map((w) => w.message).join("; ")}>
                          <TriangleAlert className="size-3.5 text-warning" />
                        </span>
                      )}
                      {mode === "mock" && (
                        <Badge variant="outline" className="border-dashed text-[10px] font-normal" title={`${connector.manifest.name} is not connected yet`}>
                          sample data
                        </Badge>
                      )}
                    </span>
                  )
                }
              />
            )
          })}
      </div>
      {hidden.length > 0 && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <EyeOff className="size-3.5" />
          {hidden.length} {hidden.length === 1 ? "widget is" : "widgets are"} hidden — needs{" "}
          {[...new Set(hidden.flatMap((h) => h.missing!))].map((c) => <code key={c}>{c}</code>)} from a connected integration.
        </p>
      )}
    </div>
  )
}
