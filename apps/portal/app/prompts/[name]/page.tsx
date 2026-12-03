import Link from "next/link"
import { notFound } from "next/navigation"
import { Badge } from "@bodash/ui/components/badge"
import { Button } from "@bodash/ui/components/button"
import { CopyTextButton } from "@/components/copy-text-button"
import { PageHeader } from "@/components/page-header"
import { listPrompts, renderPrompt } from "@/lib/gateway"

export const dynamic = "force-dynamic"

/**
 * A prompt as an agent receives it (get_prompt), readable and copyable —
 * paste it into any AI agent. Prompt arguments come from the query string
 * (?id=aws). The raw JSON stays at /api/prompts/<name> for tools.
 */
export default async function PromptPage(props: PageProps<"/prompts/[name]">) {
  const { name } = await props.params
  const query = await props.searchParams
  const args = Object.fromEntries(
    Object.entries(query).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])),
  )
  const meta = listPrompts().find((p) => p.name === name)
  const text = meta ? await renderPrompt(name, args) : undefined
  if (!meta || !text) notFound()
  const qs = new URLSearchParams(args).toString()
  return (
    <>
      <PageHeader
        title={name}
        description={meta.description}
        actions={
          <>
            <Button asChild size="sm" variant="outline">
              <Link href="/catalog?tab=prompts">All prompts</Link>
            </Button>
            <CopyTextButton value={text} />
          </>
        }
      />
      <div className="max-w-5xl space-y-4 p-6">
        <p className="text-sm text-muted-foreground">
          This is the instruction your AI agent gets from BoDash. Copy it into an agent, or let the agent fetch it itself with{" "}
          <code className="text-xs">get_prompt(&apos;{name}&apos;)</code> (MCP) or{" "}
          <Link className="underline" href={`/api/prompts/${name}${qs ? `?${qs}` : ""}`}>
            the JSON API
          </Link>
          .
        </p>
        {meta.args && meta.args.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {meta.args.map((a) => (
              <Badge key={a.name} variant="outline" className="font-mono text-[10px] font-normal" title={a.description}>
                {a.name}
                {a.required ? "" : "?"}
                {args[a.name] ? `=${args[a.name]}` : ""}
              </Badge>
            ))}
          </div>
        )}
        <div>
          <CopyTextButton value={text} label="Copy prompt to clipboard" />
        </div>
        <pre className="max-h-[70vh] overflow-auto rounded-xl border bg-muted/40 p-4 text-xs leading-relaxed whitespace-pre-wrap">{text}</pre>
      </div>
    </>
  )
}
