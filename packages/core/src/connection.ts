import { z } from "zod"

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
