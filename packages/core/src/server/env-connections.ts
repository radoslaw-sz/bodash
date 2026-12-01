import { z } from "zod"
import { ConnectionSchema, type Connection } from "../connection"
import { StoreReadOnlyError, type ConnectionStore } from "../store"

/**
 * Connections from an environment variable (BODASH_CONNECTIONS): a JSON list
 * of `{ id, connector, name?, credentials }`. For deployments, where secrets
 * belong to the platform's env and never into the database. Read-only: the
 * Portal shows that they are managed there; writes throw StoreReadOnlyError.
 */

export const ENV_CONNECTIONS = "BODASH_CONNECTIONS"
export const ENV_CONNECTIONS_READ_ONLY = `Connections are managed by ${ENV_CONNECTIONS} on this deployment.`

/** Parses the variable. Error messages name the problem and the entry, never a value (they may hold secrets). */
export function parseEnvConnections(raw: string): Connection[] {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    throw new Error(`${ENV_CONNECTIONS} is not valid JSON (expected a list of { id, connector, name?, credentials })`)
  }
  const parsed = z.array(ConnectionSchema).safeParse(json)
  if (!parsed.success) {
    const where = [...new Set(parsed.error.issues.map((i) => i.path.slice(0, 2).join(".") || "(root)"))].join(", ")
    throw new Error(`${ENV_CONNECTIONS} has invalid entries at ${where} (each: { id: "<connector>:<name>", connector, name?, credentials: { key: "value" } })`)
  }
  const ids = parsed.data.map((c) => c.id)
  const dup = ids.find((id, i) => ids.indexOf(id) !== i)
  if (dup) throw new Error(`${ENV_CONNECTIONS} lists connection "${dup}" twice`)
  for (const c of parsed.data) if (c.id.split(":")[0] !== c.connector) throw new Error(`${ENV_CONNECTIONS}: connection "${c.id}" must start with its connector "${c.connector}:"`)
  return parsed.data
}

export function createEnvConnectionStore(raw: string): ConnectionStore {
  const connections = parseEnvConnections(raw)
  const copy = <T>(v: T): T => structuredClone(v)
  const refuse = async (): Promise<never> => {
    throw new StoreReadOnlyError(ENV_CONNECTIONS_READ_ONLY)
  }
  return {
    readOnly: ENV_CONNECTIONS_READ_ONLY,
    list: async (connectorId) => copy(connectorId ? connections.filter((c) => c.connector === connectorId) : connections),
    get: async (id) => copy(connections.find((c) => c.id === id)),
    save: refuse,
    delete: refuse,
    configuredConnectorIds: async () => new Set(connections.map((c) => c.connector)),
  }
}
