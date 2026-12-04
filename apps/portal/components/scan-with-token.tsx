"use client"

import { useActionState } from "react"
import { Button } from "@bodash/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { Input } from "@bodash/ui/components/input"
import { cn } from "@bodash/ui/lib/utils"
import { createToken, type CreateTokenState } from "@/app/tokens/actions"
import { Code } from "@/components/code-lines"
import { CopyButton } from "@/components/copy-button"

/**
 * How to scan on a deployed BoDash. With auth on, the API takes only tokens,
 * so step 1 creates one right here (the first-run screen replaces every page,
 * /tokens included); step 2 prints both commands with it filled in.
 */
export function ScanWithToken({ url, pkg, auth }: { url: string; pkg: string; auth: "token" | "open" | "no-store" }) {
  const [state, action, pending] = useActionState<CreateTokenState, FormData>(createToken, {})
  const needsToken = auth !== "open"
  const env = `BODASH_URL=${url}` + (needsToken ? ` BODASH_TOKEN=${state.secret ?? "<token>"}` : "")
  const mcpEnv = `-e BODASH_URL=${url}` + (needsToken ? ` -e BODASH_TOKEN=${state.secret ?? "<token>"}` : "")
  const ready = !needsToken || !!state.secret

  return (
    <div className="space-y-6 text-sm">
      {needsToken && (
        <Card size="sm">
          <CardHeader>
            <CardTitle>1 · Create a token</CardTitle>
            <CardDescription>
              Your AI agent talks to BoDash over its API, and the API takes only tokens. One per machine; you can revoke it later under
              Tokens.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {auth === "no-store" ? (
              <p className="text-muted-foreground">
                API tokens are stored in Postgres — set <code>BODASH_DATABASE_URL</code>, or run with <code>BODASH_AUTH=disabled</code> on a
                machine only you can reach.
              </p>
            ) : state.secret ? (
              <div className="space-y-1 rounded-lg border bg-muted/40 p-3">
                <p className="font-medium">Token “{state.name}” — filled in below. Copy it now if you need it elsewhere; it is not shown again.</p>
                <p className="flex items-center gap-1 font-mono text-xs break-all">
                  {state.secret}
                  <CopyButton value={state.secret} />
                </p>
              </div>
            ) : (
              <form action={action} className="flex flex-wrap items-center gap-2">
                <Input name="name" defaultValue="claude-code" aria-label="Token name" required className="max-w-56" />
                <Button disabled={pending}>{pending ? "Creating…" : "Create token"}</Button>
                {state.error && <p role="alert" className="w-full text-destructive">{state.error}</p>}
              </form>
            )}
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {needsToken && <h3 className="font-medium">2 · Scan a repository — pick one</h3>}
        <div className={cn("grid gap-3 lg:grid-cols-2 transition-opacity", !ready && "opacity-50")}>
          <Card size="sm">
            <CardHeader>
              <CardTitle>Claude Code (MCP)</CardTitle>
              <CardDescription>Connect BoDash once, then in the repository ask Claude: “Scan this repo for BoDash”.</CardDescription>
            </CardHeader>
            <CardContent>
              <Code>{`claude mcp add bodash ${mcpEnv} -- npx -y ${pkg} mcp`}</Code>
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
              <Code>{`${env} npx ${pkg} scan <repo-dir>`}</Code>
            </CardContent>
          </Card>
        </div>
        {!ready && <p className="text-xs text-muted-foreground">Create the token first — the commands fill it in.</p>}
      </div>
    </div>
  )
}
