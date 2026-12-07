import type { Deployment, Project } from "@bodash-app/sdk"
import { toMigration, toProject, type ApiProject } from "./live"

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000)
/** Migration version (YYYYMMDDHHMMSS, UTC) for a moment `d` days ago. */
const version = (d: number) => daysAgo(d).toISOString().replace(/\D/g, "").slice(0, 14)

const apiProjects: ApiProject[] = [
  { id: "abcdefghijklmnopqrst", name: "storefront", region: "eu-central-1", status: "ACTIVE_HEALTHY", created_at: daysAgo(400).toISOString() },
  { id: "tsrqponmlkjihgfedcba", name: "storefront-staging", region: "eu-central-1", status: "ACTIVE_HEALTHY", created_at: daysAgo(380).toISOString() },
]

export const projects: Project[] = apiProjects.map(toProject)

const raw: [project: number, daysAgo: number, name: string][] = [
  [0, 0.2, "add_wishlist_sync"],
  [1, 0.4, "add_wishlist_sync"],
  [0, 2, "orders_add_currency_column"],
  [1, 2.5, "orders_add_currency_column"],
  [0, 6, "rls_policies_for_reviews"],
  [0, 13, "create_reviews_table"],
  [0, 27, "index_products_on_slug"],
  [0, 45, "create_carts"],
]

export const migrations: Deployment[] = raw
  .map(([p, d, name]) => toMigration(apiProjects[p]!, { version: version(d), name }))
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
