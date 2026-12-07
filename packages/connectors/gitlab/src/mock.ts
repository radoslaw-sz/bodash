import type { Commit, Deployment, PipelineRun, PullRequest } from "@bodash-app/sdk"

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
export const PROJECT = "acme/storefront"
const gl = (p: string) => `https://gitlab.com/${PROJECT}/${p}`
const jiraKeys = (msg: string) => msg.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? []

const rawCommits: [sha: string, message: string, author: string, branch: string, minutesAgo: number][] = [
  ["d41f7a2", "SHOP-142 Add Apple Pay to checkout", "Anna Kowalska", "main", 22],
  ["3be09c5", "SHOP-139 Fix cart total rounding for PLN", "Marek Wiśniewski", "main", 110],
  ["71c8e0d", "chore: update dependency next to v16.4", "renovate-bot", "main", 260],
  ["a09d4f6", "SHOP-142 Checkout: payment method selector", "Anna Kowalska", "feat/apple-pay", 330],
  ["5f2b1c8", "SHOP-131 Product page: lazy-load reviews", "Tomasz Pawlak", "main", 1_050],
  ["b86e3a1", "SHOP-128 Search: debounce input", "Ola Nowak", "main", 1_500],
]
export const commits: Commit[] = rawCommits.map(([sha, message, author, branch, m]) => ({
  kind: "commit",
  id: sha,
  provider: "gitlab",
  sha,
  message,
  author,
  branch,
  repo: PROJECT,
  timestamp: ago(m),
  url: gl(`-/commit/${sha}`),
  refs: jiraKeys(message),
}))

export const mergeRequests: PullRequest[] = [
  { number: 211, title: "SHOP-142 Apple Pay in checkout", author: "anna.k", state: "open", branch: "feat/apple-pay", checks: "pending", c: 340, u: 18 },
  { number: 210, title: "Draft: SHOP-145 Wishlist sync between devices", author: "tomasz.p", state: "draft", branch: "feat/wishlist-sync", checks: "failing", c: 1_400, u: 70 },
  { number: 208, title: "SHOP-139 Fix rounding in cart totals", author: "marek.w", state: "merged", branch: "fix/cart-rounding", checks: "passing", c: 2_100, u: 110 },
  { number: 207, title: "Update dependency next to v16.4", author: "renovate-bot", state: "merged", branch: "renovate/next-16.x", checks: "passing", c: 3_000, u: 260 },
  { number: 203, title: "Experiment: edge runtime for PDP", author: "ola.n", state: "closed", branch: "exp/edge-pdp", checks: "failing", c: 12_500, u: 8_200 },
].map(({ c, u, ...mr }) => ({
  ...mr,
  kind: "pull-request" as const,
  id: String(9000 + mr.number),
  provider: "gitlab",
  state: mr.state as PullRequest["state"],
  checks: mr.checks as PullRequest["checks"],
  repo: PROJECT,
  createdAt: ago(c),
  updatedAt: ago(u),
  url: gl(`-/merge_requests/${mr.number}`),
  refs: jiraKeys(mr.title),
}))

export const pipelines: PipelineRun[] = [
  { id: "5012", name: "Pipeline #96", status: "in_progress", branch: "feat/apple-pay", commitSha: "a09d4f6", event: "merge_request_event", m: 5, d: undefined },
  { id: "5011", name: "Pipeline #95", status: "success", branch: "main", commitSha: "d41f7a2", event: "push", m: 22, d: 355 },
  { id: "5009", name: "Pipeline #94", status: "failure", branch: "feat/wishlist-sync", commitSha: "c20a8e4", event: "merge_request_event", m: 70, d: 520 },
  { id: "5006", name: "Pipeline #93", status: "success", branch: "main", commitSha: "3be09c5", event: "push", m: 110, d: 340 },
  { id: "5004", name: "Nightly security scan", status: "success", branch: "main", commitSha: "71c8e0d", event: "schedule", m: 480, d: 910 },
  { id: "5001", name: "Pipeline #92", status: "cancelled", branch: "main", commitSha: "71c8e0d", event: "push", m: 260, d: 35 },
].map(({ m, d, ...p }) => ({
  ...p,
  kind: "pipeline-run" as const,
  provider: "gitlab",
  status: p.status as PipelineRun["status"],
  startedAt: ago(m),
  durationSec: d,
  url: gl(`-/pipelines/${p.id}`),
  refs: [p.commitSha],
}))

export const deployments: Deployment[] = [
  { id: "3305", env: "production", status: "building", branch: "main", sha: "d41f7a2", msg: "SHOP-142 Add Apple Pay to checkout", user: "anna.k", m: 3, d: undefined },
  { id: "3301", env: "production", status: "ready", branch: "main", sha: "3be09c5", msg: "SHOP-139 Fix cart total rounding for PLN", user: "marek.w", m: 105, d: 188 },
  { id: "3300", env: "staging", status: "ready", branch: "main", sha: "3be09c5", msg: "SHOP-139 Fix cart total rounding for PLN", user: "marek.w", m: 118, d: 140 },
  { id: "3296", env: "review/feat-apple-pay", status: "ready", branch: "feat/apple-pay", sha: "a09d4f6", msg: "SHOP-142 Checkout: payment method selector", user: "anna.k", m: 320, d: 95 },
  { id: "3290", env: "production", status: "error", branch: "main", sha: "71c8e0d", msg: "chore: update dependency next to v16.4", user: "renovate-bot", m: 255, d: 410 },
].map(({ env, sha, msg, user, m, d, ...x }) => ({
  ...x,
  kind: "deployment" as const,
  provider: "gitlab",
  project: "storefront",
  environment: (env === "production" ? "production" : "preview") as Deployment["environment"],
  status: x.status as Deployment["status"],
  commitSha: sha,
  commitMessage: msg,
  creator: user,
  createdAt: ago(m),
  durationSec: d,
  url: gl("-/environments"),
  refs: [sha, ...jiraKeys(msg)],
}))
