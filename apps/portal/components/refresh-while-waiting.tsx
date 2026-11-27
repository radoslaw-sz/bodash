"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"

/**
 * Re-renders server components periodically so progress / a scan submitted
 * via MCP or CLI shows up without a manual reload. With `redirectTo`, it
 * navigates to `redirectTo` once the first scan has been stored.
 */
export function RefreshWhileWaiting({ intervalMs = 2000, redirectTo }: { intervalMs?: number; redirectTo?: string }) {
  const router = useRouter()
  useEffect(() => {
    const id = setInterval(async () => {
      if (redirectTo) {
        const res = await fetch("/api/scans", { cache: "no-store" }).catch(() => undefined)
        const body = (await res?.json().catch(() => undefined)) as { scans?: unknown[] } | undefined
        if (body?.scans?.length) {
          clearInterval(id)
          router.push(redirectTo)
          router.refresh()
          return
        }
      }
      router.refresh()
    }, intervalMs)
    return () => clearInterval(id)
  }, [router, intervalMs, redirectTo])
  return null
}
