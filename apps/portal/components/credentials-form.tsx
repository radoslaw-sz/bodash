import type { CatalogConnector } from "@devportal/core"
import { Button } from "@devportal/ui/components/button"
import { Input } from "@devportal/ui/components/input"
import { Label } from "@devportal/ui/components/label"
import { saveCredentials } from "@/app/actions"

/** Generated from the connector manifest's `credentials` fields. Secrets never go through the AI. Grows to fill a flex column parent. */
export function CredentialsForm({ connector }: { connector: CatalogConnector }) {
  return (
    <form action={saveCredentials} className="flex flex-1 flex-col gap-3">
      <input type="hidden" name="connectorId" value={connector.id} />
      {connector.credentials.map((f) => (
        <div key={f.key} className="space-y-1.5">
          <Label htmlFor={`${connector.id}-${f.key}`}>
            {f.label}
            {f.required && <span className="text-destructive">*</span>}
          </Label>
          <Input
            id={`${connector.id}-${f.key}`}
            name={f.key}
            type={f.secret ? "password" : "text"}
            placeholder={f.placeholder}
            required={f.required}
            autoComplete="off"
          />
          {f.help && <p className="text-xs text-muted-foreground">{f.help}</p>}
        </div>
      ))}
      {/* mt-auto: in a stretched card the actions sit at the bottom, aligned across a row. */}
      <div className="mt-auto flex items-center gap-3 pt-1">
        <Button type="submit" size="sm">
          {connector.status === "connected" ? "Update" : "Connect"}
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
