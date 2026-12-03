/**
 * Small, fixed sample data for block examples (snapshot tests, catalog
 * previews, AI examples). Times are relative to FIXTURE_NOW so relative
 * formatting ("3d ago") is stable when tests freeze the clock there.
 */

export const FIXTURE_NOW = Date.parse("2026-11-30T12:00:00Z")
const ago = (minutes: number) => new Date(FIXTURE_NOW - minutes * 60_000).toISOString()
const base = (id: string, provider: string) => ({ id, provider, refs: [] as string[] })

export const commits = [
  { ...base("c1", "github"), kind: "commit", sha: "a1b2c3d", message: "SHOP-142 Add Apple Pay to checkout", author: "anna-k", repo: "acme/storefront", branch: "main", timestamp: ago(35), url: "https://github.com/acme/storefront/commit/a1b2c3d" },
  { ...base("c2", "github"), kind: "commit", sha: "e4f5a6b", message: "Fix rounding in cart totals", author: "marek-w", repo: "acme/storefront", branch: "main", timestamp: ago(180), url: "https://github.com/acme/storefront/commit/e4f5a6b" },
  { ...base("c3", "github"), kind: "commit", sha: "c7d8e9f", message: "Bump next from 16.3 to 16.4", author: "renovate", repo: "acme/storefront", branch: "main", timestamp: ago(1500), url: "https://github.com/acme/storefront/commit/c7d8e9f" },
]

export const pullRequests = [
  { ...base("418", "github"), kind: "pull-request", number: 418, title: "SHOP-142 Apple Pay in checkout", author: "anna-k", state: "open", repo: "acme/storefront", branch: "feat/apple-pay", checks: "passing", createdAt: ago(4 * 1440), updatedAt: ago(60), url: "https://github.com/acme/storefront/pull/418" },
  { ...base("417", "github"), kind: "pull-request", number: 417, title: "SHOP-145 Wishlist sync", author: "tomasz-p", state: "draft", repo: "acme/storefront", branch: "feat/wishlist", checks: "failing", createdAt: ago(9 * 1440), updatedAt: ago(1440), url: "https://github.com/acme/storefront/pull/417" },
]

export const runs = [
  { ...base("r1", "github"), kind: "pipeline-run", name: "CI", status: "success", branch: "main", commitSha: "a1b2c3d", event: "push", startedAt: ago(30), durationSec: 312, url: "https://github.com/acme/storefront/actions/runs/1" },
  { ...base("r2", "github"), kind: "pipeline-run", name: "CI", status: "failure", branch: "feat/apple-pay", commitSha: "f00ba12", event: "pull_request", startedAt: ago(95), durationSec: 188, url: "https://github.com/acme/storefront/actions/runs/2" },
]

export const deployments = [
  { ...base("d1", "vercel"), kind: "deployment", project: "storefront", environment: "production", status: "ready", branch: "main", commitSha: "a1b2c3d", commitMessage: "SHOP-142 Add Apple Pay to checkout", creator: "anna-k", createdAt: ago(25), durationSec: 74 },
  { ...base("d2", "vercel"), kind: "deployment", project: "storefront", environment: "preview", status: "error", branch: "feat/wishlist", commitSha: "0ddba11", commitMessage: "SHOP-145 Wishlist sync", creator: "tomasz-p", createdAt: ago(240), durationSec: 41 },
]

export const projects = [
  { ...base("p1", "vercel"), kind: "project", name: "storefront", framework: "nextjs", repo: "acme/storefront", productionUrl: "https://shop.acme.dev", updatedAt: ago(25) },
]

export const errors = [
  { ...base("e1", "sentry"), kind: "error", title: "TypeError: Cannot read properties of undefined (reading 'total')", culprit: "app/checkout/page.tsx in CartSummary", project: "storefront", environment: "production", level: "error", status: "unresolved", events: 214, users: 87, release: "storefront@2026.11.30", firstSeen: ago(25), lastSeen: ago(3), url: "https://acme.sentry.io/issues/1" },
  { ...base("e2", "sentry"), kind: "error", title: "TimeoutError: payment provider did not answer in 10s", culprit: "POST /api/checkout", project: "storefront", environment: "production", level: "warning", status: "resolved", events: 9, users: 6, firstSeen: ago(3 * 1440), lastSeen: ago(1500), url: "https://acme.sentry.io/issues/2" },
]

export const monitors = [
  { ...base("m1", "betterstack"), kind: "monitor", name: "Storefront home", type: "http", target: "https://shop.acme.dev", status: "up", service: "storefront", environment: "production", responseMs: 182, uptimePct: 99.95, statusSince: ago(6 * 1440), lastCheckedAt: ago(1) },
  { ...base("m2", "betterstack"), kind: "monitor", name: "Checkout API", type: "http", target: "https://shop.acme.dev/api/health", status: "down", service: "storefront", environment: "production", responseMs: 10_000, uptimePct: 99.2, statusSince: ago(12), lastCheckedAt: ago(1) },
  { ...base("m3", "betterstack"), kind: "monitor", name: "Nightly export", type: "cron", target: "export-orders", status: "paused", service: "backoffice", lastCheckedAt: ago(2 * 1440) },
]

/** A day series (commits per day). */
export const perDay = [
  { bucket: "2026-11-26", commits: 4 },
  { bucket: "2026-11-27", commits: 0 },
  { bucket: "2026-11-28", commits: 7 },
  { bucket: "2026-11-29", commits: 2 },
  { bucket: "2026-11-30", commits: 5 },
]
