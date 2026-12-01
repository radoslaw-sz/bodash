"use client"

import type { Range } from "@bodash/core"
import { useCallback } from "react"
import type { BlockInput } from "./define"

/**
 * The one way a catalog block reaches data after it rendered: re-read one of
 * its widget's own inputs with another range (≤ 90 days) — the catalog's
 * `portal.query`. Needs `query: true` in the block's manifest; the Portal
 * checks the widget, the input and the range again (POST /api/blocks/query).
 * Without a saved view (catalog previews, tests) `enabled` is false.
 */
export function useInputQuery({ viewId, widgetId }: { viewId?: string; widgetId: string }) {
  const query = useCallback(
    async (input: string, opts: { range: Range }): Promise<BlockInput> => {
      if (!viewId) throw new Error("only widgets of a saved view can query")
      const res = await fetch("/api/blocks/query", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ viewId, widgetId, input, range: opts.range }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((body.errors ?? [body.error ?? `HTTP ${res.status}`]).join("; "))
      return body as BlockInput
    },
    [viewId, widgetId],
  )
  return { query, enabled: !!viewId }
}
