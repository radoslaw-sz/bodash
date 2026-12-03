"use client"

import { useActionState } from "react"
import { Button } from "@bodash/ui/components/button"
import { Input } from "@bodash/ui/components/input"
import { SCOPE_HELP } from "@/lib/token-scopes"
import { createToken, type CreateTokenState } from "@/app/tokens/actions"
import { CopyButton } from "./copy-button"

export function TokenForm({ url, version }: { url: string; version: string }) {
  const pkg = version === "dev" ? "@bodash-app/cli" : `@bodash-app/cli@${version}`
  const [state, action, pending] = useActionState<CreateTokenState, FormData>(createToken, {})
  return (
    <div className="space-y-4">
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
        <Button disabled={pending}>{pending ? "Creating…" : "Create token"}</Button>
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      </form>
      {state.secret && (
        <div className="space-y-2 rounded-lg border bg-muted/40 p-4 text-sm">
          <p className="font-medium">Token “{state.name}” — copy it now, it is not shown again.</p>
          <p className="flex items-center gap-1 font-mono text-xs break-all">{state.secret}<CopyButton value={state.secret} /></p>
          <p className="text-muted-foreground">Connect Claude Code:</p>
          <p className="flex items-start gap-1 font-mono text-xs break-all">
            {`claude mcp add bodash -e BODASH_URL=${url} -e BODASH_TOKEN=${state.secret} -- npx -y ${pkg} mcp`}
            <CopyButton value={`claude mcp add bodash -e BODASH_URL=${url} -e BODASH_TOKEN=${state.secret} -- npx -y ${pkg} mcp`} />
          </p>
        </div>
      )}
    </div>
  )
}
