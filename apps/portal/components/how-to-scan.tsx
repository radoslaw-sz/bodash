import Link from "next/link"
import { findWorkspaceRoot } from "@bodash/core/server"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { CopyPromptButton } from "@/components/copy-prompt-button"
import { CopyButton } from "@/components/copy-button"
import { portalUrl } from "@/lib/gateway"

/** Shell/slash commands, one per line, each with its own copy button. */
export function Code({ children, spaced }: { children: string | string[]; spaced?: boolean }) {
  const lines = (Array.isArray(children) ? children.join("") : children).split("\n")
  return (
    <div className={spaced ? "space-y-2 font-mono text-xs" : "divide-y divide-border/60 rounded-md bg-muted font-mono text-xs"}>
      {lines.map((line, i) => (
        <div key={i} className={spaced ? "flex items-center gap-2 rounded-md bg-muted py-1.5 pr-1 pl-3" : "flex items-center gap-2 py-1 pr-1 pl-3"}>
          <code className="min-w-0 flex-1 whitespace-pre-wrap break-all">{line}</code>
          <CopyButton value={line} />
        </div>
      ))}
    </div>
  )
}

export function HowToScan() {
  // A container has no checkout: point at the npm CLI and the Tokens page instead.
  if (process.env.NODE_ENV === "production") {
    const url = portalUrl()
    return (
      <div className="grid gap-3 text-sm lg:grid-cols-2">
        <Card size="sm">
          <CardHeader>
            <CardTitle>MCP</CardTitle>
            <CardDescription>
              Create a token in <Link className="underline" href="/tokens">Tokens</Link>, then connect Claude Code (the page prints this command with your token):
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Code>{`claude mcp add bodash -e BODASH_URL=${url} -e BODASH_TOKEN=<token> -- npx -y @bodash-app/cli mcp`}</Code>
          </CardContent>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardTitle>CLI (headless)</CardTitle>
            <CardDescription>Reads the repository locally (<code>claude -p</code>) and submits the result here:</CardDescription>
          </CardHeader>
          <CardContent>
            <Code>{`BODASH_URL=${url} BODASH_TOKEN=<token> npx @bodash-app/cli scan <repo-dir>`}</Code>
          </CardContent>
        </Card>
      </div>
    )
  }
  const root = quote(findWorkspaceRoot())
  return (
    <div className="grid gap-3 text-sm lg:grid-cols-3">
      <Card size="sm">
        <CardHeader>
          <CardTitle>MCP</CardTitle>
          <CardDescription>In the repo to scan, with the bodash MCP server enabled:</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <Code>/mcp__bodash__scan-repo</Code>
          <p className="text-xs text-muted-foreground">
            or just ask "Scan this repo for BoDash".
            <CopyPromptButton name="scan-repo" iconOnly />
          </p>
        </CardContent>
      </Card>
      <Card size="sm">
        <CardHeader>
          <CardTitle>Claude Code plugin</CardTitle>
          <CardDescription>Install once, works in every repo (MCP + skill):</CardDescription>
        </CardHeader>
        <CardContent>
          <Code spaced>{`/plugin marketplace add ${root}\n/plugin install bodash@bodash`}</Code>
        </CardContent>
      </Card>
      <Card size="sm">
        <CardHeader>
          <CardTitle>CLI (headless)</CardTitle>
          <CardDescription>Runs <code>claude -p</code> with a JSON schema and submits the result:</CardDescription>
        </CardHeader>
        <CardContent>
          <Code>{`pnpm --dir ${root} bodash scan <repo-dir>`}</Code>
        </CardContent>
      </Card>
    </div>
  )
}

/** Quote a path for the shell only when it needs it. */
const quote = (p: string) => (/^[\w@%+=:,./-]+$/.test(p) ? p : `'${p.replace(/'/g, "'\\''")}'`)
