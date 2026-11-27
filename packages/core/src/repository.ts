import { z } from "zod"
import type { ScanResult } from "./scan"

/**
 * Repository = one resource found by discovery (one per scanned repo). It is
 * a scope target, not the owner of views: a widget reads from one, several or
 * all repositories, and a view can mix them freely.
 */

export const RepositorySchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  defaultBranch: z.string().optional(),
  headSha: z.string().optional().describe("HEAD commit at scan time"),
  scannedAt: z.string().optional(),
  /** Public identifiers per connector id, from the scan (e.g. github → { owner, repo }). */
  identifiers: z.record(z.string(), z.record(z.string(), z.string())).default({}),
  /** Connector ids detected in this repository. */
  integrations: z.array(z.string()).default([]),
})

export type Repository = z.infer<typeof RepositorySchema>

/** Which repositories a data source reads from: '*' = every scanned repository that uses the connector. */
export const RepoScopeSchema = z.union([z.literal("*"), z.array(z.string().min(1)).min(1)])
export type RepoScope = z.infer<typeof RepoScopeSchema>

export function repositoryFromScan(scan: ScanResult): Repository {
  const identifiers: Repository["identifiers"] = {}
  for (const i of scan.integrations) if (i.identifiers && Object.keys(i.identifiers).length) identifiers[i.connector] = i.identifiers
  return {
    id: scan.repo.id,
    name: scan.repo.name,
    defaultBranch: scan.repo.defaultBranch,
    headSha: scan.repo.headSha,
    scannedAt: scan.scannedAt,
    identifiers,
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
