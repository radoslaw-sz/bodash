import type { CatalogConnector } from "@bodash/core"
import { Button } from "@bodash/ui/components/button"
import { Input } from "@bodash/ui/components/input"
import { Label } from "@bodash/ui/components/label"
import { saveCredentials } from "@/app/actions"
import { getUserStore } from "@/lib/auth"
import { canAdmin } from "@/lib/permissions"
import { connectionsReadOnly } from "@/lib/store"

/**
 * Generated from the connector manifest's `credentials` fields. Secrets never go through the AI. Grows to fill a flex column parent.
 * - default: connect the integration (its default connection) or update it;
 * - `connection`: edit that account — blank fields keep their value; `values` prefill NON-secret fields only;
 * - `addAccount`: another account with its own name.
 */
export async function CredentialsForm({
  connector,
  connection,
  values,
  addAccount,
}: {
  connector: CatalogConnector
  connection?: { id: string; name?: string }
  /** Current values of non-secret fields (e.g. a team id) — never pass secrets here. */
  values?: Record<string, string>
  addAccount?: boolean
}) {
  const readOnly = connectionsReadOnly()
  if (readOnly) return <p className="text-sm text-muted-foreground">{readOnly}</p>
  // Credentials are an admin's to enter: say whom to ask instead of offering a form that would be refused.
  if (!(await canAdmin())) return <p className="text-sm text-muted-foreground">{await askAnAdmin(connector.name)}</p>
  const prefix = `${connection?.id ?? (addAccount ? `${connector.id}-new` : connector.id)}`
  const secretKeys = new Set(connector.credentials.filter((f) => f.secret).map((f) => f.key))
  return (
    <form action={saveCredentials} className="flex flex-1 flex-col gap-3">
      <input type="hidden" name="connectorId" value={connector.id} />
      {connection && <input type="hidden" name="connectionId" value={connection.id} />}
      {(addAccount || connection) && (
        <div className="space-y-1.5">
          <Label htmlFor={`${prefix}-name`}>
            Account name{addAccount && <span className="text-destructive">*</span>}
          </Label>
          <Input id={`${prefix}-name`} name="name" defaultValue={connection?.name} placeholder="e.g. Work, Personal, Acme team" required={addAccount} autoComplete="off" />
        </div>
      )}
      {connector.credentials.map((f) => (
        <div key={f.key} className="space-y-1.5">
          <Label htmlFor={`${prefix}-${f.key}`}>
            {f.label}
            {f.required && !connection && <span className="text-destructive">*</span>}
          </Label>
          <Input
            id={`${prefix}-${f.key}`}
            name={f.key}
            type={f.secret ? "password" : "text"}
            placeholder={connection && f.secret ? "Unchanged — enter a new value to replace it" : f.placeholder}
            defaultValue={!secretKeys.has(f.key) ? values?.[f.key] : undefined}
            required={f.required && !connection}
            autoComplete="off"
          />
          {(f.help || (connection && f.kind === "url" && secretKeys.size > 0)) && (
            <p className="text-xs text-muted-foreground">
              {f.help}
              {connection && f.kind === "url" && secretKeys.size > 0 && " Changing it requires re-entering the secret fields."}
            </p>
          )}
        </div>
      ))}
      {/* mt-auto: in a stretched card the actions sit at the bottom, aligned across a row. */}
      <div className="mt-auto flex items-center gap-3 pt-1">
        <Button type="submit" size="sm">
          {addAccount ? "Add account" : connection ? "Save" : connector.status === "connected" ? "Update" : "Connect"}
        </Button>
        {connector.credentialsUrl && (
          <a href={connector.credentialsUrl} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground underline">
            Create a token
          </a>
        )}
      </div>
    </form>
  )
}

/** "An admin connects GitHub: ask Ada or Ola." — the active admins and owners, or the instance owner when there is no account yet. */
async function askAnAdmin(integration: string) {
  const members = (await getUserStore()?.list()) ?? []
  const names = members.filter((m) => !m.disabled && (m.role === "admin" || m.role === "owner")).map((m) => m.name)
  if (!names.length) return `Ask the instance owner to connect ${integration}.`
  const list = names.length > 3 ? `${names.slice(0, 3).join(", ")} or another admin` : names.length < 2 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`
  return `An admin connects ${integration}: ask ${list}.`
}
