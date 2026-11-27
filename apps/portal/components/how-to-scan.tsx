import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@devportal/ui/components/card"

export function Code({ children }: { children: React.ReactNode }) {
  return <pre className="overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs">{children}</pre>
}

export function HowToScan() {
  return (
    <div className="grid gap-3 text-sm lg:grid-cols-3">
      <Card size="sm">
        <CardHeader>
          <CardTitle>Claude Code / Cursor (MCP)</CardTitle>
          <CardDescription>In the repo to scan, with the devportal MCP server enabled:</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <Code>/mcp__devportal__scan-repo</Code>
          <p className="text-xs text-muted-foreground">
            or just ask „Zeskanuj to repo dla DevPortalu”. Prompt:{" "}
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
          <Code>{`/plugin marketplace add <path-to-devportal>\n/plugin install devportal@devportal`}</Code>
        </CardContent>
      </Card>
      <Card size="sm">
        <CardHeader>
          <CardTitle>CLI (headless)</CardTitle>
          <CardDescription>Runs <code>claude -p</code> with a JSON schema and submits the result:</CardDescription>
        </CardHeader>
        <CardContent>
          <Code>{`pnpm --dir <path-to-devportal> devportal scan <repo-dir>`}</Code>
        </CardContent>
      </Card>
    </div>
  )
}
