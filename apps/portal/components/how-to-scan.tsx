import { findWorkspaceRoot } from "@bodash/core/server"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { Code } from "@/components/code-lines"
import { CopyPromptButton } from "@/components/copy-prompt-button"
import { ScanWithToken } from "@/components/scan-with-token"
import { getAuthConfig, getTokenStore } from "@/lib/auth"
import { portalUrl } from "@/lib/gateway"
import { APP_VERSION } from "@/lib/version"

export function HowToScan() {
  // A container has no checkout: the npm CLI, with a token created right here when auth is on.
  if (process.env.NODE_ENV === "production") {
    const config = getAuthConfig()
    const auth = !config.enabled ? "open" : getTokenStore() ? "token" : "no-store"
    const pkg = APP_VERSION === "dev" ? "@bodash-app/cli" : `@bodash-app/cli@${APP_VERSION}`
    return <ScanWithToken url={portalUrl()} pkg={pkg} auth={auth} />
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
