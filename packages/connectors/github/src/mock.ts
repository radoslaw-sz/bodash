import type { Commit, PipelineRun, PullRequest } from "@bodash-app/sdk"

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const REPO = "acme/storefront"
const gh = (p: string) => `https://github.com/${REPO}/${p}`
const jiraKeys = (msg: string) => msg.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? []

const rawCommits: [sha: string, message: string, author: string, branch: string, minutesAgo: number][] = [
  ["a1f3c9e", "SHOP-142 Add Apple Pay to checkout", "anna.k", "main", 18],
  ["9be27d1", "SHOP-139 Fix cart total rounding for PLN", "marek.w", "main", 95],
  ["4c0d8aa", "chore: bump next to 16.4", "renovate[bot]", "main", 240],
  ["e71b2f4", "SHOP-142 Checkout: payment method selector", "anna.k", "feat/apple-pay", 310],
  ["0d93ac2", "SHOP-131 Product page: lazy-load reviews", "tomasz.p", "main", 1_020],
  ["57aa1e0", "SHOP-128 Search: debounce input", "ola.n", "main", 1_480],
  ["c3e9b77", "fix(api): retry on 429 from inventory service", "marek.w", "main", 2_900],
  ["f8a6d10", "SHOP-120 New footer with legal links", "ola.n", "main", 4_300],
]

export const commits: Commit[] = rawCommits.map(([sha, message, author, branch, m]) => ({
  kind: "commit",
  id: sha,
  provider: "github",
  sha,
  message,
  author,
  branch,
  repo: REPO,
  timestamp: ago(m),
  url: gh(`commit/${sha}`),
  refs: jiraKeys(message),
}))

export const pullRequests: PullRequest[] = [
  { number: 418, title: "SHOP-142 Apple Pay in checkout", author: "anna.k", state: "open", branch: "feat/apple-pay", checks: "pending", rr: 2, c: 320, u: 15 },
  { number: 417, title: "SHOP-145 Wishlist sync between devices", author: "tomasz.p", state: "draft", branch: "feat/wishlist-sync", checks: "failing", rr: 0, c: 1_300, u: 60 },
  { number: 415, title: "SHOP-139 Fix rounding in cart totals", author: "marek.w", state: "merged", branch: "fix/cart-rounding", checks: "passing", c: 2_000, u: 95 },
  { number: 414, title: "Bump next from 16.3 to 16.4", author: "renovate[bot]", state: "merged", branch: "renovate/next", checks: "passing", c: 2_880, u: 240 },
  { number: 410, title: "SHOP-131 Lazy-load product reviews", author: "tomasz.p", state: "merged", branch: "perf/reviews", checks: "passing", c: 5_000, u: 1_020 },
  { number: 402, title: "Experiment: edge runtime for PDP", author: "ola.n", state: "closed", branch: "exp/edge-pdp", checks: "failing", c: 12_000, u: 8_000 },
].map(({ c, u, rr, ...pr }) => ({
  ...pr,
  requestedReviewers: rr ?? 0,
  kind: "pull-request" as const,
  id: String(pr.number),
  provider: "github",
  state: pr.state as PullRequest["state"],
  checks: pr.checks as PullRequest["checks"],
  repo: REPO,
  createdAt: ago(c),
  updatedAt: ago(u),
  url: gh(`pull/${pr.number}`),
  refs: jiraKeys(pr.title),
}))

export const workflowRuns: PipelineRun[] = [
  { id: "9001", name: "CI", status: "in_progress", branch: "feat/apple-pay", commitSha: "e71b2f4", event: "pull_request", m: 4, d: undefined },
  { id: "9000", name: "CI", status: "success", branch: "main", commitSha: "a1f3c9e", event: "push", m: 18, d: 312 },
  { id: "8998", name: "E2E (Playwright)", status: "failure", branch: "feat/wishlist-sync", commitSha: "b44e0c1", event: "pull_request", m: 62, d: 740 },
  { id: "8995", name: "CI", status: "success", branch: "main", commitSha: "9be27d1", event: "push", m: 95, d: 298 },
  { id: "8990", name: "Release", status: "success", branch: "main", commitSha: "9be27d1", event: "workflow_dispatch", m: 100, d: 145 },
  { id: "8987", name: "CI", status: "cancelled", branch: "main", commitSha: "4c0d8aa", event: "push", m: 240, d: 40 },
  { id: "8980", name: "CodeQL", status: "success", branch: "main", commitSha: "0d93ac2", event: "schedule", m: 1_020, d: 520 },
].map(({ m, d, ...r }) => ({
  ...r,
  kind: "pipeline-run" as const,
  provider: "github",
  status: r.status as PipelineRun["status"],
  startedAt: ago(m),
  durationSec: d,
  url: gh(`actions/runs/${r.id}`),
  refs: [r.commitSha],
}))
