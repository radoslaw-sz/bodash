"use client"

import type { SandboxCompiled } from "@bodash/core/sandbox"
import { buildFrameHtml, runtimeAssets } from "@bodash/sandbox/frame"
import { mountSandbox, type SandboxHandle, type SandboxStatus } from "@bodash/sandbox/host"
import { Skeleton } from "@bodash/ui/components/skeleton"
import { useEffect, useRef, useState } from "react"
import type { BlockInput } from "../define"

/**
 * Client side of a sandbox widget: fetches the block's compiled code (immutable
 * per version), builds the frame document and mounts it through the host,
 * which talks to the frame only through a MessagePort. Queries from the frame
 * go to /api/sandbox/query, which checks them again.
 */

const bundles = new Map<string, Promise<SandboxCompiled>>()
function bundle(blockId: string, version: number): Promise<SandboxCompiled> {
  const key = `${blockId}@${version}`
  let p = bundles.get(key)
  if (!p) {
    p = fetch(`/api/sandbox-blocks/${encodeURIComponent(blockId)}/${version}/bundle`).then(async (res) => {
      if (!res.ok) throw new Error(`sandbox block "${blockId}" v${version} could not be loaded (${res.status})`)
      return (await res.json()) as SandboxCompiled
    })
    p.catch(() => bundles.delete(key))
    bundles.set(key, p)
  }
  return p
}

const themeNow = (): "light" | "dark" => (document.documentElement.classList.contains("dark") ? "dark" : "light")

export interface SandboxFrameProps {
  blockId: string
  version: number
  props: Record<string, unknown>
  inputs: Record<string, BlockInput>
  viewId?: string
  widgetId: string
  runtimeHash: string
  origin?: string
  title?: string
}

export function SandboxFrame({ blockId, version, props, inputs, viewId, widgetId, runtimeHash, origin, title }: SandboxFrameProps) {
  const container = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<SandboxStatus>({ state: "loading" })

  useEffect(() => {
    let handle: SandboxHandle | undefined
    let cancelled = false
    setStatus({ state: "loading" })
    const init = { props, inputs: inputs as Record<string, unknown>, theme: themeNow() }
    const onQuery = viewId
      ? async (input: string, range: unknown) => {
          const res = await fetch("/api/sandbox/query", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ viewId, widgetId, input, range }),
          })
          const body = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error((body.errors ?? [body.error ?? `HTTP ${res.status}`]).join("; "))
          return body
        }
      : undefined
    const mount = (frame: { srcdoc?: string; src?: string }) => {
      if (cancelled || !container.current) return
      handle = mountSandbox({ container: container.current, ...frame, title: title ?? `Sandbox block ${blockId}`, init, onQuery, onStatus: (s) => !cancelled && setStatus(s) })
    }
    if (origin) mount({ src: `${origin.replace(/\/$/, "")}/sandbox/frame/${encodeURIComponent(blockId)}/${version}` })
    else
      bundle(blockId, version).then(
        (compiled) => mount({ srcdoc: buildFrameHtml(runtimeAssets(window.location.origin, runtimeHash), compiled) }),
        (err: Error) => !cancelled && setStatus({ state: "failed", message: err.message }),
      )
    const themes = new MutationObserver(() => handle?.setTheme(themeNow()))
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    return () => {
      cancelled = true
      themes.disconnect()
      handle?.destroy()
    }
  }, [blockId, version, props, inputs, viewId, widgetId, runtimeHash, origin, title])

  return (
    <div className="relative min-h-10">
      <div ref={container} />
      {status.state === "loading" && <Skeleton className="absolute inset-0 h-full min-h-24 w-full" />}
      {status.state === "failed" && (
        <p className="rounded-md bg-destructive/10 p-3 font-mono text-xs text-destructive">
          Sandbox block “{blockId}” v{version} stopped: {status.message}
        </p>
      )}
    </div>
  )
}
