import type { Deployment, Project } from "@devportal/core"

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

export const projects: Project[] = [
  { id: "prj_storefront", name: "storefront-web", framework: "nextjs", repo: "acme/storefront", productionUrl: "https://shop.acme.dev", m: 18 },
  { id: "prj_docs", name: "storefront-docs", framework: "nextra", repo: "acme/storefront", productionUrl: "https://docs.acme.dev", m: 4_300 },
  { id: "prj_admin", name: "admin-panel", framework: "vite", repo: "acme/admin", productionUrl: "https://admin.acme.dev", m: 900 },
].map(({ m, ...p }) => ({
  ...p,
  kind: "project" as const,
  provider: "vercel",
  updatedAt: ago(m),
  url: `https://vercel.com/acme/${p.name}`,
  refs: p.repo ? [p.repo] : [],
}))

type Raw = [id: string, project: string, env: Deployment["environment"], status: Deployment["status"], branch: string, sha: string, msg: string, creator: string, minutesAgo: number, durationSec?: number]

const raw: Raw[] = [
  ["dpl_8Kq", "storefront-web", "preview", "building", "feat/apple-pay", "e71b2f4", "SHOP-142 Checkout: payment method selector", "anna.k", 3],
  ["dpl_7Jm", "storefront-web", "production", "ready", "main", "a1f3c9e", "SHOP-142 Add Apple Pay to checkout", "anna.k", 16, 74],
  ["dpl_6Hx", "storefront-web", "preview", "error", "feat/wishlist-sync", "b44e0c1", "SHOP-145 Sync wishlist via API", "tomasz.p", 60, 41],
  ["dpl_5Gc", "storefront-web", "production", "ready", "main", "9be27d1", "SHOP-139 Fix cart total rounding for PLN", "marek.w", 93, 71],
  ["dpl_4Fb", "storefront-web", "production", "canceled", "main", "4c0d8aa", "chore: bump next to 16.4", "renovate[bot]", 238, 12],
  ["dpl_3Ea", "admin-panel", "production", "ready", "main", "77d1e02", "Orders table: export CSV", "ola.n", 900, 38],
  ["dpl_2Dz", "storefront-web", "production", "ready", "main", "0d93ac2", "SHOP-131 Product page: lazy-load reviews", "tomasz.p", 1_018, 69],
  ["dpl_1Cy", "storefront-docs", "production", "ready", "main", "f8a6d10", "SHOP-120 New footer with legal links", "ola.n", 4_298, 55],
]

export const deployments: Deployment[] = raw.map(([id, project, environment, status, branch, commitSha, commitMessage, creator, m, durationSec]) => ({
  kind: "deployment",
  id,
  provider: "vercel",
  project,
  environment,
  status,
  branch,
  commitSha,
  commitMessage,
  creator,
  createdAt: ago(m),
  durationSec,
  url: `https://${project}-${id.slice(4).toLowerCase()}.vercel.app`,
  refs: [commitSha, ...(commitMessage.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? [])],
}))
