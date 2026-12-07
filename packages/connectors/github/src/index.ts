import { defineConnector, perValue, type DimensionValue, type Entity, type PullRequest, type ViewSpecInput } from "@bodash-app/sdk"
import { enrichPullRequests, fetchCommits, fetchPullRequests, fetchWorkflowRuns, fetchWorkflows, type GithubCtx } from "./live"
import { commits, pullRequests, workflowRuns } from "./mock"

/** A table in a dashboard card keeps a few columns, so it fits the card without scrolling sideways. */
const cardColumns = <C extends { field: string }>(columns: C[], fields: string[]) => columns.filter((c) => fields.includes(c.field))

const repoParam = { key: "repo", label: "Repository (owner/name) — filled from the scope's repositories", example: "acme/storefront" }
const branchParam = { key: "branch", label: "Branch", example: "main" }

/** 'github.com/acme/shop' (repo id) or scan identifiers → 'acme/shop'. */
function ownerRepo(repoId: string, ids: Record<string, string> = {}): string | undefined {
  if (ids.owner && ids.repo) return `${ids.owner}/${ids.repo}`
  if (ids.repo?.includes("/")) return ids.repo
  const m = repoId.match(/^github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?$/)
  return m?.[1]
}

// ---- template building blocks ---------------------------------------------------

type Source = NonNullable<ViewSpecInput["widgets"][number]["source"]>
const gh = (resource: string, extra: Partial<Source> = {}): Source => ({ connector: "github", resource, ...extra })
const isIn = (field: string, value: string[]) => ({ field, op: "in" as const, value })
const count = (as: string, field: string, value: string[]) => ({ op: "count" as const, as, where: [isIn(field, value)] })
const commitItem = { title: { field: "message" }, subtitle: ["author", "branch"], aside: [{ field: "sha", format: "code" }, "timestamp"], refs: true }
const runItem = { title: { field: "name" }, status: "status", subtitle: ["branch", { field: "commitSha", format: "code" }, "event"], aside: ["startedAt", "durationSec"] }
const prColumns = [
  { field: "number", label: "#", format: "text" },
  { field: "title", format: "link" },
  { field: "state" },
  { field: "checks" },
  { field: "author" },
  { field: "updatedAt", label: "Updated" },
]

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
            { id: "open-prs", block: "stat", source: gh("pull-requests", { transform: { where: [isIn("state", ["open", "draft"])] } }), props: { label: "Open PRs" }, layout: { w: 6 } },
            { id: "failing-runs", block: "stat", source: gh("workflow-runs", { range: { last: "7d" }, transform: { where: [isIn("status", ["failure"])] } }), props: { label: "Failed runs (7d)", tone: "danger" }, layout: { w: 6 } },
            { id: "runs", block: "list", source: gh("workflow-runs"), props: { ...runItem, limit: 3 }, layout: { w: 12 } },
          ],
        }, {
          id: "commits",
          title: "Recent commits",
          size: { w: 4, h: 4 },
          widgets: [
            { id: "commits", block: "list", source: gh("commits", { params: { branch: "main" } }), props: { ...commitItem, limit: 5 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          { id: "open-prs", block: "stat", source: gh("pull-requests", { transform: { where: [isIn("state", ["open", "draft"])] } }), props: { label: "Open PRs" }, layout: { w: 3 } },
          { id: "commits-count", block: "stat", source: gh("commits", { params: { branch: "main" }, range: { last: "7d" } }), props: { label: "Commits on main (7d)" }, layout: { w: 3 } },
          {
            id: "runs-kpis",
            block: "stat-row",
            source: gh("workflow-runs", { range: { last: "7d" }, transform: { aggregate: [count("failed", "status", ["failure"]), count("running", "status", ["in_progress", "queued"])] } }),
            props: { items: [{ field: "failed", label: "Failed runs (7d)", tone: "danger" }, { field: "running", label: "Running now" }] },
            layout: { w: 6 },
          },
          { id: "prs", title: "Pull requests", block: "table", source: gh("pull-requests"), props: { columns: prColumns }, layout: { w: 12 } },
          { id: "runs", title: "Workflow runs", block: "list", source: gh("workflow-runs"), props: runItem, layout: { w: 6 } },
          { id: "commits", title: "Recent commits", block: "list", source: gh("commits"), props: commitItem, layout: { w: 6 } },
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
            { id: "open", block: "stat", source: gh("pull-requests", { params: { state: "open" } }), props: { label: "Ready for review" }, layout: { w: 6 } },
            { id: "failing", block: "stat", source: gh("pull-requests", { params: { state: "open" }, transform: { where: [isIn("checks", ["failing"])] } }), props: { label: "Failing checks", tone: "danger" }, layout: { w: 6 } },
            { id: "queue", block: "table", source: gh("pull-requests", { params: { state: "open" } }), props: { columns: cardColumns(prColumns, ["title", "checks", "updatedAt"]), pageSize: 5 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          { id: "open", block: "stat", source: gh("pull-requests", { params: { state: "open" } }), props: { label: "Ready for review" }, layout: { w: 4 } },
          { id: "drafts", block: "stat", source: gh("pull-requests", { params: { state: "draft" } }), props: { label: "Drafts" }, layout: { w: 4 } },
          { id: "failing", block: "stat", source: gh("pull-requests", { params: { state: "open" }, transform: { where: [isIn("checks", ["failing"])] } }), props: { label: "Failing checks", tone: "danger" }, layout: { w: 4 } },
          { id: "queue", title: "Open pull requests", block: "table", source: gh("pull-requests", { params: { state: "open" } }), props: { columns: prColumns }, layout: { w: 12 } },
          { id: "draft-list", title: "Drafts", block: "table", source: gh("pull-requests", { params: { state: "draft" } }), props: { columns: prColumns }, layout: { w: 12 } },
        ],
      },
      {
        id: "github-ci-health",
        title: "CI health",
        description: "GitHub Actions runs: failures, runs in progress and the run history of the last week.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            {
              id: "kpis",
              block: "stat-row",
              source: gh("workflow-runs", { range: { last: "7d" }, transform: { aggregate: [count("failed", "status", ["failure"]), count("running", "status", ["queued", "in_progress"])] } }),
              props: { items: [{ field: "failed", label: "Failed (7d)", tone: "danger" }, { field: "running", label: "Queued / running", tone: "warning" }] },
              layout: { w: 12 },
            },
            { id: "runs", block: "list", source: gh("workflow-runs"), props: { ...runItem, limit: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          {
            id: "kpis",
            block: "stat-row",
            source: gh("workflow-runs", { range: { last: "7d" }, transform: { aggregate: [count("passed", "status", ["success"]), count("failed", "status", ["failure"]), count("running", "status", ["queued", "in_progress"])] } }),
            props: { items: [{ field: "passed", label: "Passed (7d)", tone: "success" }, { field: "failed", label: "Failed (7d)", tone: "danger" }, { field: "running", label: "Queued / running", tone: "warning" }] },
            layout: { w: 12 },
          },
          {
            id: "per-day",
            title: "Runs per day",
            block: "chart",
            source: gh("workflow-runs", { range: { last: "7d" }, transform: { groupBy: { field: "startedAt", bucket: "day" }, aggregate: [count("passed", "status", ["success"]), count("failed", "status", ["failure"])] } }),
            props: { type: "bar", stacked: true, series: [{ field: "passed", label: "Passed", tone: "success" }, { field: "failed", label: "Failed", tone: "danger" }], height: 180 },
            layout: { w: 12 },
          },
          { id: "runs", title: "Workflow runs", block: "list", source: gh("workflow-runs", { range: { last: "7d" } }), props: { ...runItem, limit: 30 }, layout: { w: 12 } },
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
            { id: "commits", block: "list", source: gh("commits", { params: { branch: "main" } }), props: { ...commitItem, limit: 5 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          { id: "commits", title: "Commits on main", block: "list", source: gh("commits", { params: { branch: "main" } }), props: { ...commitItem, limit: 20 }, layout: { w: 7 } },
          { id: "runs", title: "Runs on main", block: "list", source: gh("workflow-runs", { params: { branch: "main" } }), props: runItem, layout: { w: 5 } },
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
