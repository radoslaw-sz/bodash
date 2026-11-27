import type { Entity, EntityKind } from "./entities"
import type { Repository } from "./repository"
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
  /**
   * Capabilities beyond reading resources (every resource already provides
   * `<entity>:read`), e.g. `pipeline-run:write` once the connector has actions.
   * Only granted while the connector is connected.
   */
  capabilities?: string[]
  /** Views the Portal can propose right after the connector is set up. Without scope: the user picks repositories when adding. */
  templates?: ViewSpecInput[]
}

/**
 * How a repository in a data source's scope turns into resource params for
 * this connector (e.g. GitHub → { repo: 'owner/name' }). Only params a
 * resource declares are applied, and a widget's explicit params always win.
 */
export interface ConnectorBinding {
  repo?(repo: Repository): Record<string, string | undefined>
}

export type Credentials = Record<string, string>

export interface FetchContext {
  credentials?: Credentials
  /** "live" once credentials are saved; connectors serve mock data otherwise. */
  mode: "mock" | "live"
}

export interface Connector {
  manifest: ConnectorManifest
  bind?: ConnectorBinding
  fetch(resource: string, params: Record<string, string>, ctx: FetchContext): Promise<Entity[]>
}

export function defineConnector(connector: Connector): Connector {
  return connector
}

/** Provider-neutral capabilities: `<entity>:read` per resource + declared extras. */
export function connectorCapabilities(manifest: Pick<ConnectorManifest, "resources" | "capabilities">): string[] {
  return [...new Set([...manifest.resources.map((r) => readCapability(r.entity)), ...(manifest.capabilities ?? [])])]
}

export const readCapability = (entity: string) => `${entity}:read`
