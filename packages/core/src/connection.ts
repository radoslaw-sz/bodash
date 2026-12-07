import { z } from "zod"
import type { CredentialField } from "./connector"

/**
 * Connection = one set of credentials for an integration (an account, a team).
 * Several per provider are allowed by the model; the Portal creates one per
 * provider for now (`<connector>:default`). Credentials enter only through
 * Portal forms — never through MCP — and live in `.bodash/config.json`.
 */
export const ConnectionSchema = z.object({
  // The connector part may carry a namespace (`acme.jira:main`).
  id: z.string().regex(/^[a-z0-9][a-z0-9.-]*:[a-z0-9][a-z0-9-]*$/, "'<connector>:<name>'"),
  connector: z.string().min(1),
  name: z.string().optional(),
  credentials: z.record(z.string(), z.string()),
})

export type Connection = z.infer<typeof ConnectionSchema>

export const defaultConnectionId = (connectorId: string) => `${connectorId}:default`

/** Connector id of a connection id ('github:work' → 'github'). */
export const connectorOfConnection = (connectionId: string) => connectionId.split(":")[0]!

/**
 * Credentials of a connection saved from a form. Blank fields keep the stored
 * value, except secrets after an address change: when a `kind: "url"` field
 * differs from the stored one, every secret field must be entered again, so a
 * stored token is never sent to a server it was not entered for.
 */
export function mergeCredentials(fields: CredentialField[], existing: Record<string, string> | undefined, input: Record<string, string>): Record<string, string> {
  const given = (key: string) => (input[key] ?? "").trim()
  if (existing) {
    const moved = fields.filter((f) => f.kind === "url" && given(f.key) && given(f.key) !== (existing[f.key] ?? "").trim())
    const blank = fields.filter((f) => f.secret && !given(f.key))
    if (moved.length && blank.length) {
      throw new Error(`Changing ${moved.map((f) => f.label).join(", ")} requires re-entering ${blank.map((f) => f.label).join(", ")}.`)
    }
  }
  const credentials: Record<string, string> = { ...existing }
  for (const f of fields) if (given(f.key)) credentials[f.key] = given(f.key)
  const missing = fields.filter((f) => f.required && !credentials[f.key])
  if (missing.length) throw new Error(`Missing ${missing.map((f) => f.label).join(", ")}`)
  return credentials
}
