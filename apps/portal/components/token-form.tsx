"use client"

import { useActionState } from "react"
import { Button } from "@bodash/ui/components/button"
import { Input } from "@bodash/ui/components/input"
import { mcpAddCommand } from "@bodash/core"
import { SCOPE_HELP } from "@/lib/token-scopes"
import { createToken, type CreateTokenState } from "@/app/tokens/actions"
import { CopyButton } from "./copy-button"

export function TokenForm({ url, version }: { url: string; version: string }) {
  const pkg = version === "dev" ? "@bodash-app/cli" : `@bodash-app/cli@${version}`
  const [state, action, pending] = useActionState<CreateTokenState, FormData>(createToken, {})
  return (
    <div className="space-y-4">
      <div className="space-y-1 text-sm">
        <p className="text-muted-foreground">On a computer with a browser, no token to copy — this opens BoDash and asks you to authorize it:</p>
        <p className="flex items-center gap-1 font-mono text-xs break-all">
          {`npx ${pkg} login ${url}`}
          <CopyButton value={`npx ${pkg} login ${url}`} />
        </p>
      </div>
      <form action={action} className="space-y-3">
        <Input name="name" placeholder="Name, e.g. laptop-ania" aria-label="Token name" required className="max-w-sm" />
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <legend className="mb-1 text-xs text-muted-foreground">Scopes</legend>
          {SCOPE_HELP.map((s) => (
            <label key={s.scope} className="flex items-center gap-1.5" title={s.help}>
              <input type="checkbox" name="scope" value={s.scope} defaultChecked={s.default} />
              <code>{s.scope}</code>
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-1.5 text-sm" title="Without it a token stops working after 90 days without use">
          <input type="checkbox" name="never" value="1" /> Never expires
        </label>
        <Button disabled={pending}>{pending ? "Creating…" : "Create token"}</Button>
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      </form>
      {state.secret && (
        <div className="space-y-2 rounded-lg border bg-muted/40 p-4 text-sm">
          <p className="font-medium">Token “{state.name}” — copy it now, it is not shown again.</p>
          <p className="flex items-center gap-1 font-mono text-xs break-all">{state.secret}<CopyButton value={state.secret} /></p>
          <p className="text-muted-foreground">On the computer it is for, run this and paste the token (then Ctrl-D); the CLI keeps it in its own config file:</p>
          <p className="flex items-start gap-1 font-mono text-xs break-all">
            {`npx ${pkg} login ${url} --token-stdin`}
            <CopyButton value={`npx ${pkg} login ${url} --token-stdin`} />
          </p>
          <p className="text-muted-foreground">Then connect Claude Code (no secret in it):</p>
          <p className="flex items-start gap-1 font-mono text-xs break-all">
            {mcpAddCommand({ url, pkg })}
            <CopyButton value={mcpAddCommand({ url, pkg })} />
          </p>
          <p className="text-xs text-muted-foreground">Other MCP clients: <code>BODASH_URL</code> and <code>BODASH_TOKEN</code> in their server settings.</p>
        </div>
      )}
    </div>
  )
}
