import Link from "next/link"
import { findWorkspaceRoot } from "@devportal/core/server"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@devportal/ui/components/card"
import { CopyButton } from "@/components/copy-button"

/** Shell/slash commands, one per line, each with its own copy button. */
export function Code({ children }: { children: string | string[] }) {
  const lines = (Array.isArray(children) ? children.join("") : children).split("\n")
  return (
    <div className="divide-y divide-border/60 rounded-md bg-muted font-mono text-xs">
      {lines.map((line, i) => (
        <div key={i} className="flex items-center gap-2 py-1 pr-1 pl-3">
          <code className="min-w-0 flex-1 overflow-x-auto whitespace-pre">{line}</code>
          <CopyButton value={line} />
        </div>
      ))}
    </div>
  )
}

export function HowToScan() {
  const root = quote(findWorkspaceRoot())
  return (
    <div className="grid gap-3 text-sm lg:grid-cols-3">
      <Card size="sm">
        <CardHeader>
          <CardTitle>MCP</CardTitle>
          <CardDescription>In the repo to scan, with the devportal MCP server enabled:</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <Code>/mcp__devportal__scan-repo</Code>
          <p className="text-xs text-muted-foreground">
            or just ask "Scan this repo for DevPortal". Prompt:{" "}
            <Link className="underline" href="/api/prompts/scan-repo">scan-repo</Link>
          </p>
        </CardContent>
      </Card>
      <Card size="sm">
        <CardHeader>
          <CardTitle>Claude Code plugin</CardTitle>
          <CardDescription>Install once, works in every repo (MCP + skill):</CardDescription>
        </CardHeader>
        <CardContent>
          <Code>{`/plugin marketplace add ${root}\n/plugin install devportal@devportal`}</Code>
        </CardContent>
      </Card>
      <Card size="sm">
        <CardHeader>
          <CardTitle>CLI (headless)</CardTitle>
          <CardDescription>Runs <code>claude -p</code> with a JSON schema and submits the result:</CardDescription>
        </CardHeader>
        <CardContent>
          <Code>{`pnpm --dir ${root} devportal scan <repo-dir>`}</Code>
        </CardContent>
      </Card>
    </div>
  )
}

/** Quote a path for the shell only when it needs it. */
const quote = (p: string) => (/^[\w@%+=:,./-]+$/.test(p) ? p : `'${p.replace(/'/g, "'\\''")}'`)
