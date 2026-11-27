import { defineConnector, type Entity } from "@devportal/core"
import { commits, pullRequests, workflowRuns } from "./mock"

const repoParam = { key: "repo", label: "Repository (owner/name)", example: "acme/storefront" }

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
      { id: "commits", title: "Commits", description: "Recent commits; JIRA-style keys in messages land in refs.", entity: "commit", params: [repoParam, { key: "branch", label: "Branch", example: "main" }] },
      { id: "pull-requests", title: "Pull requests", description: "Pull requests with state and check status.", entity: "pull-request", params: [repoParam, { key: "state", label: "State (open|draft|merged|closed)" }] },
      { id: "workflow-runs", title: "Workflow runs", description: "GitHub Actions runs.", entity: "pipeline-run", params: [repoParam, { key: "branch", label: "Branch" }] },
    ],
    templates: [
      {
        id: "github-overview",
        title: "GitHub overview",
        description: "Pull requests, CI runs and recent commits.",
        createdBy: "template",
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
    ],
  },

  // TODO(live): call the GitHub REST API when ctx.mode === "live".
  async fetch(resource, params) {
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
