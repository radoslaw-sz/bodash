"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"

/** Re-renders server components periodically so progress / a scan submitted via MCP or CLI shows up without a manual reload. */
export function RefreshWhileWaiting({ intervalMs = 2000 }: { intervalMs?: number }) {
  const router = useRouter()
  useEffect(() => {
    const id = setInterval(() => router.refresh(), intervalMs)
    return () => clearInterval(id)
  }, [router, intervalMs])
  return null
}
