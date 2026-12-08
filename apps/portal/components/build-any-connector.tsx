"use client"

import { useState } from "react"
import { Hammer } from "lucide-react"
import { Input } from "@bodash/ui/components/input"
import { CopyPromptButton } from "@/components/copy-prompt-button"

/** Empty state of Browse integrations: any service can get a connector, built by the user's AI agent. */
export function BuildAnyConnector({ defaultNamespace }: { defaultNamespace?: string }) {
  const [name, setName] = useState("")
  const [namespace, setNamespace] = useState(defaultNamespace ?? "")
  const slug = (v: string) => v.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  // With a namespace the agent builds the user's own extension (`acme.jira`), outside BoDash's code.
  const id = slug(name) && (slug(namespace) ? `${slug(namespace)}.${slug(name)}` : slug(name))
  return (
    <div id="build-connector" className="scroll-mt-6 space-y-3 rounded-xl border-2 border-dashed border-warning/60 bg-warning/5 p-5">
      <div className="flex items-start gap-3">
        <Hammer className="mt-0.5 size-4 text-warning" />
        <div className="space-y-1">
          <h2 className="text-sm font-medium">Missing an integration? Build it with your AI agent</h2>
          <p className="text-sm text-muted-foreground">
            BoDash can read from any service with an API. Type its name, copy the prompt and paste it into your agent (Claude Code):
            it reads the provider&apos;s API docs and scaffolds the connector. Credentials are entered here afterwards, never given to the agent.
          </p>
          <p className="text-sm text-muted-foreground">
            With your namespace it becomes your own connector, in your BoDash project (the folder <code>npx @bodash-app/cli new</code> made), deployed with{" "}
            <code>bodash deploy</code> — no image to build. Without a namespace it becomes a built-in connector (a pull request to BoDash, from a bodash checkout).
          </p>
        </div>
      </div>
      <div className="flex max-w-xl items-center gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Jira, PagerDuty, Linear" aria-label="Service name" />
        <Input value={namespace} onChange={(e) => setNamespace(e.target.value)} placeholder="Namespace (optional)" aria-label="Your namespace, for your own extension" className="w-44" />
        {id ? <CopyPromptButton name="build-connector" args={{ id }} /> : <span className="text-xs text-muted-foreground">Enter a name</span>}
      </div>
    </div>
  )
}
