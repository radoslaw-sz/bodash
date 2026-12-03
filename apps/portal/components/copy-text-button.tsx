"use client"

import { useEffect, useState } from "react"
import { Check, Copy } from "lucide-react"
import { Button } from "@bodash/ui/components/button"

/** A labelled "Copy" button for a larger text (a prompt to paste into an agent). */
export function CopyTextButton({ value, label = "Copy prompt" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <Button type="button" size="sm" onClick={() => navigator.clipboard.writeText(value).then(() => setCopied(true))}>
      {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
      {copied ? "Copied" : label}
    </Button>
  )
}
