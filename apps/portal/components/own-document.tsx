"use client"

import { useEffect } from "react"

/**
 * When a session ends during a click in the app, the browser swaps only the page and keeps the app's frame around the
 * sign-in form. Load it afresh then.
 */
export function OwnDocument() {
  useEffect(() => {
    if (document.querySelector('[data-slot="sidebar-wrapper"]')) window.location.reload()
  }, [])
  return null
}
