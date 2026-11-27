import type { Entity, EntityKind } from "./entities"
import type { ViewSpecInput } from "./view"

/**
 * Connector = plugin that brings data from an external system (GitHub,
 * Vercel, JIRA, AWS…) into the Portal as normalized entities.
 */

export interface CredentialField {
  key: string
  label: string
  secret?: boolean
  required?: boolean
  help?: string
  placeholder?: string
}

export interface ResourceParam {
  key: string
  label: string
  required?: boolean
  example?: string
}

export interface ConnectorResource {
  id: string
  title: string
  description: string
  entity: EntityKind
  params?: ResourceParam[]
}

export interface ConnectorManifest {
  id: string
  name: string
  description: string
  /** Lucide icon name; UI decides how to render it. */
  icon?: string
  /** Docs URL where the user can create a token. */
  credentialsUrl?: string
  credentials: CredentialField[]
  /**
   * Hints for the `scan-repo` prompt: what in a repository suggests this
   * integration is in use. Claude Code reads these; the Portal does not scan.
   */
  detect: {
    files?: string[]
    dependencies?: string[]
    patterns?: string[]
  }
  resources: ConnectorResource[]
  /** Views the Portal can propose right after the connector is set up. */
  templates?: ViewSpecInput[]
}

export type Credentials = Record<string, string>

export interface FetchContext {
  credentials?: Credentials
  /** "live" once credentials are saved; connectors serve mock data otherwise. */
  mode: "mock" | "live"
}

export interface Connector {
  manifest: ConnectorManifest
  fetch(resource: string, params: Record<string, string>, ctx: FetchContext): Promise<Entity[]>
}

export function defineConnector(connector: Connector): Connector {
  return connector
}
