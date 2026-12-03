"use client"

import { useEffect, useState } from "react"
import { Check, Copy, Loader2 } from "lucide-react"
import { Button } from "@bodash/ui/components/button"

/** Fetches the rendered prompt on click and copies it — paste it into an agent. */
export function CopyPromptButton({
  name,
  args,
  label,
  prefix,
  iconOnly,
  size = "sm",
  variant = "outline",
}: {
  name: string
  args?: Record<string, string>
  label?: string
  /** Just the icon (like CopyButton), for inline use next to a prompt name. */
  iconOnly?: boolean
  /** Text put before the prompt, e.g. the user's own request. */
  prefix?: string
  size?: "sm" | "xs"
  variant?: "outline" | "ghost"
}) {
  const [state, setState] = useState<"idle" | "loading" | "copied" | "error">("idle")
  useEffect(() => {
    if (state !== "copied" && state !== "error") return
    const t = setTimeout(() => setState("idle"), 1500)
    return () => clearTimeout(t)
  }, [state])

  async function copy() {
    setState("loading")
    try {
      const qs = new URLSearchParams(args).toString()
      const res = await fetch(`/api/prompts/${encodeURIComponent(name)}${qs ? `?${qs}` : ""}`)
      const body = (await res.json()) as { text?: string }
      if (!res.ok || !body.text) throw new Error("no prompt")
      await navigator.clipboard.writeText(prefix ? `${prefix}\n\n${body.text}` : body.text)
      setState("copied")
    } catch {
      setState("error")
    }
  }

  const Icon = state === "loading" ? Loader2 : state === "copied" ? Check : Copy
  if (iconOnly)
    return (
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={state === "copied" ? "Copied" : "Copy prompt"}
        title={state === "copied" ? "Copied" : state === "error" ? "Failed" : "Copy prompt"}
        className="size-6 shrink-0 align-middle text-muted-foreground hover:text-foreground"
        onClick={copy}
        disabled={state === "loading"}
      >
        <Icon className={state === "loading" ? "size-3.5 animate-spin" : state === "copied" ? "size-3.5 text-success" : "size-3.5"} />
      </Button>
    )
  return (
    <Button type="button" size={size} variant={variant} onClick={copy} disabled={state === "loading"}>
      <Icon data-icon="inline-start" className={state === "loading" ? "animate-spin" : undefined} />
      {state === "copied" ? "Copied" : state === "error" ? "Failed" : (label ?? "Copy prompt")}
    </Button>
  )
}
