"use client"

import { useState } from "react"

export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(command).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1800)
        })
      }}
      className="bg-ink text-paper group flex items-center gap-4 px-4 py-3 font-mono text-sm"
      aria-label={`Copy ${command}`}
    >
      <span className="text-signal">$</span>
      <span>{command}</span>
      <span className="text-paper/60 group-hover:text-paper ml-2 text-xs">
        {copied ? "copied" : "copy"}
      </span>
    </button>
  )
}
