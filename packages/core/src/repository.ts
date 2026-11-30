import { z } from "zod"
import { defaultConnectionId } from "./connection"
import type { ScanResult } from "./scan"
import { DimensionScopeSchema, type DimensionScope } from "./scope"

/**
 * Repository = one resource found by discovery (one per scanned repo). It is
 * a scope target, not the owner of views: a widget reads from one, several or
 * all repositories, and a view can mix them freely.
 */

export const RepoBindingSchema = z.object({
  connection: z.string().describe("Connection id, e.g. 'github:default'"),
  ids: z.record(z.string(), z.string()).describe("Public identifiers from the scan"),
})
export type RepoBinding = z.infer<typeof RepoBindingSchema>

export const RepositorySchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  defaultBranch: z.string().optional(),
  headSha: z.string().optional().describe("HEAD commit at scan time"),
  scannedAt: z.string().optional(),
  /**
   * Per connector: which connection reads this repository and its public
   * identifiers from the scan (e.g. github → { connection: "github:default", ids: { owner, repo } }).
   */
  bindings: z.record(z.string(), RepoBindingSchema).default({}),
  /** Connector ids detected in this repository. */
  integrations: z.array(z.string()).default([]),
})

export type Repository = z.infer<typeof RepositorySchema>

/** The `repo` dimension of a scope: '*' = every scanned repository that uses the connector. */
export const RepoScopeSchema = DimensionScopeSchema
export type RepoScope = DimensionScope

/** A repository's binding for one connector; repositories without scan identifiers still use the default connection. */
export const repoBinding = (repo: Pick<Repository, "bindings">, connectorId: string): RepoBinding =>
  repo.bindings[connectorId] ?? { connection: defaultConnectionId(connectorId), ids: {} }

/**
 * A repository from its scan. `connectionFor` says which connection reads it
 * per connector (the user's pick, else the connector's primary connection);
 * without it every connector uses `<connector>:default`.
 */
export function repositoryFromScan(scan: ScanResult, connectionFor: (connectorId: string) => string = defaultConnectionId): Repository {
  const bindings: Repository["bindings"] = {}
  for (const i of scan.integrations) bindings[i.connector] = { connection: connectionFor(i.connector), ids: i.identifiers ?? {} }
  return {
    id: scan.repo.id,
    name: scan.repo.name,
    defaultBranch: scan.repo.defaultBranch,
    headSha: scan.repo.headSha,
    scannedAt: scan.scannedAt,
    bindings,
    integrations: scan.integrations.map((i) => i.connector),
  }
}

/** Short kebab-case handle of a repo, e.g. 'github.com/acme/storefront' → 'storefront'. */
export function repoHandle(repoId: string): string {
  const last = repoId.split("/").filter(Boolean).pop() ?? repoId
  return last.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "repo"
}

/** A scan older than this is flagged as possibly stale. */
export const STALE_AFTER_DAYS = 14
