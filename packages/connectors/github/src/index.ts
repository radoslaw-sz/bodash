import { defineConnector, perValue, type DimensionValue, type Entity, type PullRequest } from "@bodash/core"
import { enrichPullRequests, fetchCommits, fetchPullRequests, fetchWorkflowRuns, fetchWorkflows, type GithubCtx } from "./live"
import { commits, pullRequests, workflowRuns } from "./mock"

const repoParam = { key: "repo", label: "Repository (owner/name) — filled from the scope's repositories", example: "acme/storefront" }
const branchParam = { key: "branch", label: "Branch", example: "main" }

/** 'github.com/acme/shop' (repo id) or scan identifiers → 'acme/shop'. */
function ownerRepo(repoId: string, ids: Record<string, string> = {}): string | undefined {
  if (ids.owner && ids.repo) return `${ids.owner}/${ids.repo}`
  if (ids.repo?.includes("/")) return ids.repo
  const m = repoId.match(/^github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?$/)
  return m?.[1]
}

export const githubConnector = defineConnector({
  manifest: {
    id: "github",
    name: "GitHub",
    description: "Repositories, commits, pull requests and GitHub Actions workflow runs.",
    icon: "github",
    credentialsUrl: "https://github.com/settings/personal-access-tokens",
    credentials: [
      {
        key: "token",
        label: "Personal access token",
        secret: true,
        required: true,
        help: "Fine-grained token with read access to Contents, Pull requests and Actions.",
        placeholder: "github_pat_…",
      },
    ],
    detect: {
      files: [".github/workflows/*.yml", ".github/CODEOWNERS"],
      patterns: ["git remote pointing to github.com"],
    },
    resources: [
      { id: "commits", title: "Commits", description: "Recent commits; JIRA-style keys in messages land in refs.", entity: "commit", params: [repoParam, branchParam] },
      { id: "pull-requests", title: "Pull requests", description: "Pull requests with state and check status.", entity: "pull-request", params: [repoParam, { key: "state", label: "State (open|draft|merged|closed)" }], enriched: ["checks"] },
      {
        id: "workflow-runs",
        title: "Workflow runs",
        description: "GitHub Actions runs.",
        entity: "pipeline-run",
        params: [repoParam, branchParam, { key: "workflow", label: "Workflow file, e.g. ci.yml — filled from the github:workflow scope", example: "ci.yml" }],
      },
    ],
    dimensions: [
      {
        name: "workflow",
        label: "Workflows",
        allLabel: "All workflows",
        description: "GitHub Actions workflow files of the repositories in scope, by file name (e.g. 'ci.yml', 'deploy.yml' — the same file name in several repositories is one value). '*' = runs of every workflow. Applies to workflow runs.",
        dependsOn: ["repo"],
      },
    ],
    templates: [
      {
        id: "github-overview",
        title: "GitHub overview",
        description: "Pull requests, CI runs and recent commits.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            { id: "open-prs", block: "stat-card", source: { connector: "github", resource: "pull-requests" }, props: { label: "Open PRs", where: { field: "state", in: ["open", "draft"] } }, layout: { w: 6 } },
            { id: "failing-runs", block: "stat-card", source: { connector: "github", resource: "workflow-runs" }, props: { label: "Failed runs", where: { field: "status", in: ["failure"] }, tone: "danger" }, layout: { w: 6 } },
            { id: "runs", block: "pipeline-runs", source: { connector: "github", resource: "workflow-runs" }, props: { limit: 3 }, layout: { w: 12 } },
          ],
        }, {
          id: "commits",
          title: "Recent commits",
          size: { w: 4, h: 4 },
          widgets: [
            { id: "commits", block: "commit-list", source: { connector: "github", resource: "commits", params: { branch: "main" } }, props: { limit: 5 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          { id: "open-prs", block: "stat-card", source: { connector: "github", resource: "pull-requests" }, props: { label: "Open PRs", where: { field: "state", in: ["open", "draft"] } }, layout: { w: 3 } },
          { id: "failing-runs", block: "stat-card", source: { connector: "github", resource: "workflow-runs" }, props: { label: "Failed runs", where: { field: "status", in: ["failure"] }, tone: "danger" }, layout: { w: 3 } },
          { id: "commits-count", block: "stat-card", source: { connector: "github", resource: "commits", params: { branch: "main" } }, props: { label: "Commits on main" }, layout: { w: 3 } },
          { id: "running", block: "stat-card", source: { connector: "github", resource: "workflow-runs" }, props: { label: "Running now", where: { field: "status", in: ["in_progress", "queued"] } }, layout: { w: 3 } },
          { id: "prs", title: "Pull requests", block: "pull-request-table", source: { connector: "github", resource: "pull-requests" }, layout: { w: 12 } },
          { id: "runs", title: "Workflow runs", block: "pipeline-runs", source: { connector: "github", resource: "workflow-runs" }, layout: { w: 6 } },
          { id: "commits", title: "Recent commits", block: "commit-list", source: { connector: "github", resource: "commits" }, layout: { w: 6 } },
        ],
      },
      {
        id: "github-review-queue",
        title: "Review queue",
        description: "Open and draft pull requests with their check status — what is waiting for review.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 6, h: 5 },
          widgets: [
            { id: "open", block: "stat-card", source: { connector: "github", resource: "pull-requests", params: { state: "open" } }, props: { label: "Ready for review" }, layout: { w: 6 } },
            { id: "failing", block: "stat-card", source: { connector: "github", resource: "pull-requests" }, props: { label: "Failing checks", where: { field: "checks", in: ["failing"] }, tone: "danger" }, layout: { w: 6 } },
            { id: "queue", block: "pull-request-table", source: { connector: "github", resource: "pull-requests", params: { state: "open" } }, props: { limit: 5 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          { id: "open", block: "stat-card", source: { connector: "github", resource: "pull-requests", params: { state: "open" } }, props: { label: "Ready for review" }, layout: { w: 4 } },
          { id: "drafts", block: "stat-card", source: { connector: "github", resource: "pull-requests", params: { state: "draft" } }, props: { label: "Drafts" }, layout: { w: 4 } },
          { id: "failing", block: "stat-card", source: { connector: "github", resource: "pull-requests" }, props: { label: "Failing checks", where: { field: "checks", in: ["failing"] }, tone: "danger" }, layout: { w: 4 } },
          { id: "queue", title: "Open pull requests", block: "pull-request-table", source: { connector: "github", resource: "pull-requests", params: { state: "open" } }, layout: { w: 12 } },
          { id: "draft-list", title: "Drafts", block: "pull-request-table", source: { connector: "github", resource: "pull-requests", params: { state: "draft" } }, layout: { w: 12 } },
        ],
      },
      {
        id: "github-ci-health",
        title: "CI health",
        description: "GitHub Actions runs: failures, runs in progress and the full run history.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            { id: "failed", block: "stat-card", source: { connector: "github", resource: "workflow-runs" }, props: { label: "Failed", where: { field: "status", in: ["failure"] }, tone: "danger" }, layout: { w: 6 } },
            { id: "running", block: "stat-card", source: { connector: "github", resource: "workflow-runs" }, props: { label: "Queued / running", where: { field: "status", in: ["queued", "in_progress"] }, tone: "warning" }, layout: { w: 6 } },
            { id: "runs", block: "pipeline-runs", source: { connector: "github", resource: "workflow-runs" }, props: { limit: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          { id: "passed", block: "stat-card", source: { connector: "github", resource: "workflow-runs" }, props: { label: "Passed", where: { field: "status", in: ["success"] }, tone: "success" }, layout: { w: 4 } },
          { id: "failed", block: "stat-card", source: { connector: "github", resource: "workflow-runs" }, props: { label: "Failed", where: { field: "status", in: ["failure"] }, tone: "danger" }, layout: { w: 4 } },
          { id: "running", block: "stat-card", source: { connector: "github", resource: "workflow-runs" }, props: { label: "Queued / running", where: { field: "status", in: ["queued", "in_progress"] }, tone: "warning" }, layout: { w: 4 } },
          { id: "runs", title: "Workflow runs", block: "pipeline-runs", source: { connector: "github", resource: "workflow-runs" }, props: { limit: 30 }, layout: { w: 12 } },
        ],
      },
      {
        id: "github-main-branch",
        title: "Main branch",
        description: "What landed on main and how its CI runs went.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            { id: "commits", block: "commit-list", source: { connector: "github", resource: "commits", params: { branch: "main" } }, props: { limit: 5 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          { id: "commits", title: "Commits on main", block: "commit-list", source: { connector: "github", resource: "commits", params: { branch: "main" } }, props: { limit: 20 }, layout: { w: 7 } },
          { id: "runs", title: "Runs on main", block: "pipeline-runs", source: { connector: "github", resource: "workflow-runs", params: { branch: "main" } }, layout: { w: 5 } },
        ],
      },
    ],
  },

  bind: {
    // REST cannot batch across repositories: one query per repository.
    repo: perValue((v) => ({ repo: ownerRepo(v.id, v.ids) })),
    workflow: perValue((v) => ({ workflow: v.id })),
  },

  dimensionValues: {
    /** Workflow files of each repository in the selection; a file name found in several repositories is one value. */
    async workflow({ credentials, http, repos }) {
      if (!credentials?.token) return []
      const byId = new Map<string, DimensionValue>()
      await Promise.all(
        repos.map(async (r) => {
          const repo = ownerRepo(r.id, r.ids)
          if (!repo) return
          for (const w of await fetchWorkflows({ token: credentials.token!, repo, http: http ?? fetch })) {
            const v = byId.get(w.file) ?? { id: w.file, name: w.name, scope: { repo: [] } }
            v.scope!.repo!.push(r.id)
            byId.set(w.file, v)
          }
        }),
      )
      return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
    },
  },

  async enrich(resource, items, { credentials, mode, http }) {
    if (resource !== "pull-requests" || mode !== "live" || !credentials?.token) return items
    return enrichPullRequests({ token: credentials.token, http: http ?? fetch }, items as PullRequest[])
  },

  async fetch(resource, params, { credentials, mode, http, hint, range, order }) {
    if (mode === "live" && credentials?.token) {
      const repo = (params.repo ?? "").trim().replace(/^(https?:\/\/)?github\.com\//, "").replace(/\.git$/, "")
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo))
        throw new Error("github: no GitHub repository in scope — pick repositories for this view (or set the widget's repo param, owner/name)")
      const ctx: GithubCtx = {
        token: credentials.token,
        repo,
        http: http ?? fetch,
        limit: hint?.limit,
        all: hint?.pages === "all",
        range,
        order,
      }
      switch (resource) {
        case "commits":
          return fetchCommits(ctx, params.branch)
        case "pull-requests":
          return fetchPullRequests(ctx, params.state)
        case "workflow-runs":
          return fetchWorkflowRuns(ctx, params.branch, params.workflow)
        default:
          throw new Error(`github: unknown resource "${resource}"`)
      }
    }

    let data: Entity[]
    switch (resource) {
      case "commits":
        data = commits.filter((c) => !params.branch || c.branch === params.branch)
        break
      case "pull-requests":
        data = pullRequests.filter((p) => !params.state || p.state === params.state)
        break
      case "workflow-runs":
        data = workflowRuns.filter((r) => !params.branch || r.branch === params.branch)
        break
      default:
        throw new Error(`github: unknown resource "${resource}"`)
    }
    return data
  },
})
