import type { ErrorEntity, Project } from "@bodash-app/sdk"

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const ORG = "acme"
const web = (path: string) => `https://sentry.io/organizations/${ORG}/${path}`

/** Project slugs match the Vercel sample data, so the two connectors tell one story. */
export const projects: Project[] = [
  { id: "4501", slug: "storefront-web", platform: "javascript-nextjs", m: 90 * 1440 },
  { id: "4502", slug: "storefront-api", platform: "node", m: 120 * 1440 },
  { id: "4503", slug: "admin-panel", platform: "javascript-react", m: 60 * 1440 },
].map(({ m, slug, platform, ...p }) => ({
  ...p,
  kind: "project" as const,
  provider: "sentry",
  name: slug,
  framework: platform,
  updatedAt: ago(m),
  url: web(`projects/${slug}/`),
  refs: [],
}))

type Raw = [
  id: string, shortId: string, title: string, culprit: string, project: string, level: ErrorEntity["level"], status: ErrorEntity["status"],
  events: number, users: number | undefined, assignee: string | undefined, firstSeenMinutesAgo: number, lastSeenMinutesAgo: number, environment?: string,
]

const raw: Raw[] = [
  ["9001", "STOREFRONT-WEB-3K", "TypeError: Cannot read properties of undefined (reading 'total')", "app/checkout/page.tsx in CartSummary", "storefront-web", "error", "unresolved", 214, 87, undefined, 25, 3, "production"],
  ["9002", "STOREFRONT-API-1F", "TimeoutError: payment provider did not answer in 10s", "POST /api/checkout", "storefront-api", "fatal", "unresolved", 61, 40, "marek.w", 3 * 1440, 12, "production"],
  ["9003", "STOREFRONT-WEB-3J", "ChunkLoadError: Loading chunk 412 failed", "app/layout.tsx", "storefront-web", "warning", "unresolved", 530, 301, undefined, 5 * 1440, 41, "production"],
  ["9004", "ADMIN-PANEL-Q", "Error: CSV export exceeded 10000 rows", "components/orders-table.tsx in exportCsv", "admin-panel", "error", "unresolved", 17, 4, "ola.n", 2 * 1440, 600, "production"],
  ["9005", "STOREFRONT-WEB-3H", "TypeError: wishlist.items is not iterable", "hooks/use-wishlist.ts", "storefront-web", "error", "unresolved", 9, 6, "tomasz.p", 60, 55, "staging"],
  ["9006", "STOREFRONT-API-1E", "PrismaClientKnownRequestError: Unique constraint failed on the fields: (`sku`)", "POST /api/products", "storefront-api", "error", "resolved", 33, 2, "marek.w", 9 * 1440, 4 * 1440, "production"],
  ["9007", "STOREFRONT-WEB-3G", "Hydration failed because the initial UI does not match", "app/products/[slug]/page.tsx", "storefront-web", "warning", "ignored", 1204, 540, undefined, 20 * 1440, 90, "production"],
  ["9008", "ADMIN-PANEL-P", "NetworkError: Failed to fetch /api/orders", "lib/api.ts in request", "admin-panel", "info", "unresolved", 4, 1, undefined, 8 * 1440, 6 * 1440, "staging"],
]

export const errors: ErrorEntity[] = raw.map(([id, shortId, title, culprit, project, level, status, events, users, assignee, firstMinutesAgo, lastMinutesAgo, environment]) => ({
  kind: "error",
  id,
  provider: "sentry",
  title,
  culprit,
  project,
  environment,
  level,
  status,
  events,
  users,
  assignee,
  firstSeen: ago(firstMinutesAgo),
  lastSeen: ago(lastMinutesAgo),
  url: web(`issues/${id}/`),
  refs: [shortId],
}))
