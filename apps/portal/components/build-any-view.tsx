"use client"

import { useState } from "react"
import { Sparkles } from "lucide-react"
import { Input } from "@bodash/ui/components/input"
import { CopyPromptButton } from "@/components/copy-prompt-button"

/** Browse views: any view can be made by the user's AI agent, from a plain-language request. */
export function BuildAnyView() {
  const [request, setRequest] = useState("")
  const text = request.trim()
  return (
    <div id="build-view" className="scroll-mt-6 space-y-3 rounded-xl border-2 border-dashed border-warning/60 bg-warning/5 p-5">
      <div className="flex items-start gap-3">
        <Sparkles className="mt-0.5 size-4 text-warning" />
        <div className="space-y-1">
          <h2 className="text-sm font-medium">Missing a view? Ask your AI agent to build it</h2>
          <p className="text-sm text-muted-foreground">
            Describe what you want to see, copy the prompt and paste it into your agent (with the BoDash MCP server enabled). It picks the data and blocks and
            creates the view; if no block fits, it can write a custom one.
          </p>
        </div>
      </div>
      <div className="flex max-w-xl items-center gap-2">
        <Input
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          placeholder="e.g. Jira tasks linked to commits, deploys per week"
          aria-label="What should the view show"
        />
        {text ? (
          <CopyPromptButton name="create-view" prefix={`User request: ${text}`} />
        ) : (
          <span className="shrink-0 text-xs text-muted-foreground">Describe the view</span>
        )}
      </div>
    </div>
  )
}
