"use client"

import { useActionState, useEffect, useState } from "react"
import { CheckCircle2 } from "lucide-react"
import { Button } from "@bodash/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { Input } from "@bodash/ui/components/input"
import { mcpAddCommand } from "@bodash/core"
import { createToken, type CreateTokenState } from "@/app/tokens/actions"
import { Code } from "@/components/code-lines"
import { CopyButton } from "@/components/copy-button"

type Auth = "token" | "open" | "no-store"
interface Connected {
  name: string
  lastUsedAt: string
}

const POLL_MS = 3000
const SCAN_ASK = "Scan this repo for BoDash"

/**
 * How to scan on a deployed BoDash. Once a token has been used (Claude Code or the CLI already talks to BoDash —
 * `bodash init` and `bodash login` do that), it says so and only asks for the scan; until then it shows
 * `bodash login` (the token comes through the browser, never through the clipboard) and the MCP command, which
 * holds no secret. The first-run screen replaces every page, /tokens included, so a token for a machine without a
 * browser is created here too.
 */
export function ScanWithToken({ url, pkg, auth }: { url: string; pkg: string; auth: Auth }) {
  const connected = useConnected(auth === "token")
  if (connected)
    return (
      <div className="space-y-4 text-sm">
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-success" aria-hidden />
              Claude Code is connected
            </CardTitle>
            <CardDescription>
              Token “{connected.name}”, last used {new Date(connected.lastUsedAt).toLocaleString()}. In the repository to add, ask Claude Code:
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="flex items-center gap-1 rounded-md bg-muted py-1.5 pr-1 pl-3 font-mono text-xs">
              <span className="flex-1">“{SCAN_ASK}”</span>
              <CopyButton value={SCAN_ASK} />
            </p>
          </CardContent>
        </Card>
        <details className="group">
          <summary className="cursor-pointer text-muted-foreground">Connect another computer</summary>
          <div className="pt-4">
            <Setup url={url} pkg={pkg} auth={auth} />
          </div>
        </details>
      </div>
    )
  return <Setup url={url} pkg={pkg} auth={auth} />
}

/** Polls /api/tokens/status until a token has been used (only where tokens exist). */
function useConnected(enabled: boolean): Connected | undefined {
  const [connected, setConnected] = useState<Connected>()
  useEffect(() => {
    if (!enabled || connected) return
    let stop = false
    const check = () =>
      fetch("/api/tokens/status", { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<{ connected: Connected | null }>) : undefined))
        .then((b) => !stop && b?.connected && setConnected(b.connected))
        .catch(() => undefined)
    void check()
    const t = setInterval(check, POLL_MS)
    return () => {
      stop = true
      clearInterval(t)
    }
  }, [enabled, connected])
  return connected
}

function Setup({ url, pkg, auth }: { url: string; pkg: string; auth: Auth }) {
  const needsToken = auth !== "open"
  return (
    <div className="space-y-6 text-sm">
      {auth === "no-store" && (
        <p className="text-muted-foreground">
          API tokens are stored in Postgres — set <code>BODASH_DATABASE_URL</code>, or run with <code>BODASH_AUTH=disabled</code> on a machine
          only you can reach.
        </p>
      )}
      {needsToken && (
        <Card size="sm">
          <CardHeader>
            <CardTitle>1 · Sign in the CLI on your computer</CardTitle>
            <CardDescription>
              Opens BoDash in your browser; one click gives that computer an API token, kept in its own config file (never in Claude Code&apos;s
              settings). Revoke it any time under API tokens.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Code>{`npx ${pkg} login ${url}`}</Code>
            {auth === "token" && <TokenForStdin url={url} pkg={pkg} />}
          </CardContent>
        </Card>
      )}
      <div className="space-y-3">
        <h3 className="font-medium">{needsToken ? "2 · " : ""}Scan a repository — pick one</h3>
        <div className="grid gap-3 lg:grid-cols-2">
          <Card size="sm">
            <CardHeader>
              <CardTitle>Claude Code (MCP)</CardTitle>
              <CardDescription>Connect BoDash once, for every repository; then in a repository ask Claude: “{SCAN_ASK}”.</CardDescription>
            </CardHeader>
            <CardContent>
              <Code>{mcpAddCommand({ url, pkg })}</Code>
            </CardContent>
          </Card>
          <Card size="sm">
            <CardHeader>
              <CardTitle>CLI (headless)</CardTitle>
              <CardDescription>
                Reads the repository locally (<code>claude -p</code>) and submits the result here:
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Code>{`npx ${pkg} scan <repo-dir>`}</Code>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

/** For a computer without a browser (SSH): a token made here, pasted into `bodash login --token-stdin`. */
function TokenForStdin({ url, pkg }: { url: string; pkg: string }) {
  const [state, action, pending] = useActionState<CreateTokenState, FormData>(createToken, {})
  return (
    <details>
      <summary className="cursor-pointer text-xs text-muted-foreground">No browser on that computer?</summary>
      <div className="space-y-2 pt-3">
        {state.secret ? (
          <>
            <p className="flex items-center gap-1 font-mono text-xs break-all">
              {state.secret}
              <CopyButton value={state.secret} />
            </p>
            <p className="text-xs text-muted-foreground">Shown once. Run this there and paste the token (then Ctrl-D):</p>
            <Code>{`npx ${pkg} login ${url} --token-stdin`}</Code>
          </>
        ) : (
          <form action={action} className="flex flex-wrap items-center gap-2">
            <Input name="name" defaultValue="cli" aria-label="Token name" required className="max-w-56" />
            <Button size="sm" variant="outline" disabled={pending}>
              {pending ? "Creating…" : "Create a token"}
            </Button>
            {state.error && (
              <p role="alert" className="w-full text-destructive">
                {state.error}
              </p>
            )}
          </form>
        )}
      </div>
    </details>
  )
}
