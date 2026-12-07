import { defineConnector, perValue, type Entity, type PullRequest, type ViewSpecInput } from "@bodash-app/sdk"
import { DEFAULT_HOST, enrichMergeRequests, fetchCommits, fetchDeployments, fetchMergeRequests, fetchPipelines, type GitlabCtx } from "./live"
import { commits, deployments, mergeRequests, pipelines } from "./mock"

/** A table in a dashboard card keeps a few columns, so it fits the card without scrolling sideways. */
const cardColumns = <C extends { field: string }>(columns: C[], fields: string[]) => columns.filter((c) => fields.includes(c.field))

const projectParam = { key: "project", label: "Project path (group/subgroup/project) — filled from the scope's repositories", example: "acme/storefront" }
const branchParam = { key: "branch", label: "Branch", example: "main" }

/** The project path from a scan's identifiers or a repository id such as 'gitlab.com/acme/shop' (a self-managed host works the same: '<host>/group/sub/project'). */
export function projectPathOf(repoId: string, ids: Record<string, string> = {}): string | undefined {
  const given = ids.project ?? ids.path ?? (ids.namespace && ids.repo ? `${ids.namespace}/${ids.repo}` : ids.repo)
  if (given?.includes("/")) return given.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "")
  const m = repoId.match(/^(?:https?:\/\/)?(?:[\w-]+\.)+[\w-]+(?::\d+)?\/(.+?)(?:\.git)?$/)
  return m?.[1]?.includes("/") ? m[1] : undefined
}

// ---- template building blocks ---------------------------------------------------

type Source = NonNullable<ViewSpecInput["widgets"][number]["source"]>
const gl = (resource: string, extra: Partial<Source> = {}): Source => ({ connector: "gitlab", resource, ...extra })
const isIn = (field: string, value: string[]) => ({ field, op: "in" as const, value })
const count = (as: string, field: string, value: string[]) => ({ op: "count" as const, as, where: [isIn(field, value)] })
const commitItem = { title: { field: "message" }, subtitle: ["author", "branch"], aside: [{ field: "sha", format: "code" }, "timestamp"], refs: true }
const pipelineItem = { title: { field: "name" }, status: "status", subtitle: ["branch", { field: "commitSha", format: "code" }, "event"], aside: ["startedAt", "durationSec"] }
const mrColumns = [
  { field: "number", label: "!", format: "text" },
  { field: "title", format: "link" },
  { field: "state" },
  { field: "checks", label: "Pipeline" },
  { field: "author" },
  { field: "updatedAt", label: "Updated" },
]
const deploymentColumns = [
  { field: "status" },
  { field: "project", format: "link" },
  { field: "environment", format: "text" },
  { field: "commitMessage", label: "Commit" },
  { field: "creator", format: "text" },
  { field: "durationSec", label: "Job" },
  { field: "createdAt", label: "Created" },
]

export const gitlabConnector = defineConnector({
  manifest: {
    id: "gitlab",
    name: "GitLab",
    description: "GitLab (gitlab.com or self-managed): commits, merge requests, CI/CD pipelines and deployments.",
    icon: "gitlab",
    credentialsUrl: "https://gitlab.com/-/user_settings/personal_access_tokens",
    credentials: [
      {
        key: "token",
        label: "Access token",
        secret: true,
        required: true,
        placeholder: "glpat-…",
        help: "A personal, project or group access token with the read_api scope (Reporter role or above).",
      },
      { key: "host", label: "GitLab URL", kind: "url", placeholder: DEFAULT_HOST, help: "Optional — the URL of a self-managed instance. Default: https://gitlab.com." },
    ],
    detect: {
      files: [".gitlab-ci.yml", ".gitlab/CODEOWNERS", ".gitlab/merge_request_templates"],
      patterns: [
        "git remote pointing to gitlab.com or a self-managed GitLab (report the full path, including subgroups, as identifiers.project — e.g. acme/platform/shop)",
        "a `include:` of GitLab CI templates, CI_* variables in scripts",
      ],
    },
    resources: [
      { id: "commits", title: "Commits", description: "Recent commits; JIRA-style keys in messages land in refs.", entity: "commit", params: [projectParam, branchParam] },
      {
        id: "merge-requests",
        title: "Merge requests",
        description: "Merge requests with state (draft = a draft MR still open) and the pipeline status of the head commit (`checks`, open ones only).",
        entity: "pull-request",
        params: [projectParam, { key: "state", label: "State (open|draft|merged|closed)" }],
        enriched: ["checks"],
      },
      {
        id: "pipelines",
        title: "Pipelines",
        description: "CI/CD pipelines, newest first. `durationSec` is creation → last update (queueing included); the list has no exact duration.",
        entity: "pipeline-run",
        params: [projectParam, branchParam],
      },
      {
        id: "deployments",
        title: "Deployments",
        description:
          "Deployments to GitLab environments. `environment` is production only for an environment named production / prod / live; development for dev / test; everything else (staging, review apps, …) is preview.",
        entity: "deployment",
        params: [
          projectParam,
          { key: "environment", label: "GitLab environment name", example: "production" },
          { key: "status", label: "created | running | success | failed | canceled | skipped | blocked" },
        ],
      },
    ],
    templates: [
      {
        id: "gitlab-overview",
        title: "GitLab overview",
        description: "Merge requests, CI pipelines and recent commits.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            { id: "open-mrs", block: "stat", source: gl("merge-requests", { transform: { where: [isIn("state", ["open", "draft"])] } }), props: { label: "Open MRs" }, layout: { w: 6 } },
            { id: "failing", block: "stat", source: gl("pipelines", { range: { last: "7d" }, transform: { where: [isIn("status", ["failure"])] } }), props: { label: "Failed pipelines (7d)", tone: "danger" }, layout: { w: 6 } },
            { id: "pipelines", block: "list", source: gl("pipelines"), props: { ...pipelineItem, limit: 3 }, layout: { w: 12 } },
          ],
        }, {
          id: "commits",
          title: "Recent commits",
          size: { w: 4, h: 4 },
          widgets: [{ id: "commits", block: "list", source: gl("commits"), props: { ...commitItem, limit: 5 }, layout: { w: 12 } }],
        }],
        widgets: [
          { id: "open-mrs", block: "stat", source: gl("merge-requests", { transform: { where: [isIn("state", ["open", "draft"])] } }), props: { label: "Open MRs" }, layout: { w: 3 } },
          { id: "commits-count", block: "stat", source: gl("commits", { range: { last: "7d" } }), props: { label: "Commits (7d)" }, layout: { w: 3 } },
          {
            id: "pipeline-kpis",
            block: "stat-row",
            source: gl("pipelines", { range: { last: "7d" }, transform: { aggregate: [count("failed", "status", ["failure"]), count("running", "status", ["in_progress", "queued"])] } }),
            props: { items: [{ field: "failed", label: "Failed pipelines (7d)", tone: "danger" }, { field: "running", label: "Running now" }] },
            layout: { w: 6 },
          },
          { id: "mrs", title: "Merge requests", block: "table", source: gl("merge-requests"), props: { columns: mrColumns }, layout: { w: 12 } },
          { id: "pipelines", title: "Pipelines", block: "list", source: gl("pipelines"), props: pipelineItem, layout: { w: 6 } },
          { id: "commits", title: "Recent commits", block: "list", source: gl("commits"), props: commitItem, layout: { w: 6 } },
        ],
      },
      {
        id: "gitlab-review-queue",
        title: "Merge request queue",
        description: "Open and draft merge requests with their pipeline status — what is waiting for review.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 6, h: 5 },
          widgets: [
            { id: "open", block: "stat", source: gl("merge-requests", { params: { state: "open" } }), props: { label: "Ready for review" }, layout: { w: 6 } },
            { id: "failing", block: "stat", source: gl("merge-requests", { params: { state: "open" }, transform: { where: [isIn("checks", ["failing"])] } }), props: { label: "Failing pipeline", tone: "danger" }, layout: { w: 6 } },
            { id: "queue", block: "table", source: gl("merge-requests", { params: { state: "open" } }), props: { columns: cardColumns(mrColumns, ["title", "checks", "updatedAt"]), pageSize: 5 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          { id: "open", block: "stat", source: gl("merge-requests", { params: { state: "open" } }), props: { label: "Ready for review" }, layout: { w: 4 } },
          { id: "drafts", block: "stat", source: gl("merge-requests", { params: { state: "draft" } }), props: { label: "Drafts" }, layout: { w: 4 } },
          { id: "failing", block: "stat", source: gl("merge-requests", { params: { state: "open" }, transform: { where: [isIn("checks", ["failing"])] } }), props: { label: "Failing pipeline", tone: "danger" }, layout: { w: 4 } },
          { id: "queue", title: "Open merge requests", block: "table", source: gl("merge-requests", { params: { state: "open" } }), props: { columns: mrColumns }, layout: { w: 12 } },
          { id: "draft-list", title: "Drafts", block: "table", source: gl("merge-requests", { params: { state: "draft" } }), props: { columns: mrColumns }, layout: { w: 12 } },
        ],
      },
      {
        id: "gitlab-ci-health",
        title: "CI health",
        description: "GitLab pipelines: failures, pipelines in progress and the history of the last two weeks.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            {
              id: "kpis",
              block: "stat-row",
              source: gl("pipelines", { range: { last: "7d" }, transform: { aggregate: [count("failed", "status", ["failure"]), count("running", "status", ["queued", "in_progress"])] } }),
              props: { items: [{ field: "failed", label: "Failed (7d)", tone: "danger" }, { field: "running", label: "Queued / running", tone: "warning" }] },
              layout: { w: 12 },
            },
            { id: "pipelines", block: "list", source: gl("pipelines"), props: { ...pipelineItem, limit: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          {
            id: "kpis",
            block: "stat-row",
            source: gl("pipelines", { range: { last: "7d" }, transform: { aggregate: [count("passed", "status", ["success"]), count("failed", "status", ["failure"]), count("running", "status", ["queued", "in_progress"])] } }),
            props: { items: [{ field: "passed", label: "Passed (7d)", tone: "success" }, { field: "failed", label: "Failed (7d)", tone: "danger" }, { field: "running", label: "Queued / running", tone: "warning" }] },
            layout: { w: 12 },
          },
          {
            id: "per-day",
            title: "Pipelines per day (14d)",
            block: "chart",
            source: gl("pipelines", { range: { last: "14d" }, transform: { groupBy: { field: "startedAt", bucket: "day" }, aggregate: [count("passed", "status", ["success"]), count("failed", "status", ["failure"])] } }),
            props: { type: "bar", stacked: true, series: [{ field: "passed", label: "Passed", tone: "success" }, { field: "failed", label: "Failed", tone: "danger" }], height: 180 },
            layout: { w: 12 },
          },
          { id: "pipelines", title: "Pipelines", block: "list", source: gl("pipelines"), props: pipelineItem, layout: { w: 12 } },
        ],
      },
      {
        id: "gitlab-deployments",
        title: "GitLab deployments",
        description: "What is deploying to production, what failed to ship and the deployment feed.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            {
              id: "kpis",
              block: "stat-row",
              source: gl("deployments", { range: { last: "7d" }, transform: { aggregate: [count("building", "status", ["building", "queued"]), count("errors", "status", ["error"])] } }),
              props: { items: [{ field: "building", label: "Deploying", tone: "warning" }, { field: "errors", label: "Failed (7d)", tone: "danger" }] },
              layout: { w: 12 },
            },
            { id: "deployments", block: "table", source: gl("deployments"), props: { columns: cardColumns(deploymentColumns, ["status", "environment", "createdAt"]), pageSize: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          {
            id: "kpis",
            block: "stat-row",
            source: gl("deployments", { range: { last: "7d" }, transform: { aggregate: [count("shipped", "status", ["ready"]), count("building", "status", ["building", "queued"]), count("errors", "status", ["error"])] } }),
            props: { items: [{ field: "shipped", label: "Deployed (7d)", tone: "success" }, { field: "building", label: "Deploying", tone: "warning" }, { field: "errors", label: "Failed (7d)", tone: "danger" }] },
            layout: { w: 12 },
          },
          { id: "deployments", title: "Deployments", block: "table", source: gl("deployments"), props: { columns: deploymentColumns }, layout: { w: 12 } },
        ],
      },
    ],
  },
  bind: {
    // REST cannot batch across projects: one query per repository.
    repo: perValue((v) => ({ project: projectPathOf(v.id, v.ids) })),
  },
  async enrich(resource, items, { credentials, mode, http }) {
    if (resource !== "merge-requests" || mode !== "live" || !credentials?.token) return items
    return enrichMergeRequests({ token: credentials.token, host: credentials.host, http: http ?? fetch }, items as PullRequest[])
  },
  async fetch(resource, params, { credentials, mode, http, hint, range, order }) {
    if (mode === "live" && credentials?.token) {
      const project = (params.project ?? "").trim().replace(/^https?:\/\/[^/]+\//, "").replace(/\.git$/, "").replace(/^\/+|\/+$/g, "")
      if (!project.includes("/")) throw new Error("gitlab: no GitLab project in scope — pick repositories for this view (or set the widget's project param, group/project)")
      const ctx: GitlabCtx = { token: credentials.token, project, host: credentials.host, http: http ?? fetch, all: hint?.pages === "all", range, order }
      switch (resource) {
        case "commits":
          return fetchCommits(ctx, params.branch)
        case "merge-requests":
          return fetchMergeRequests(ctx, params.state)
        case "pipelines":
          return fetchPipelines(ctx, params.branch)
        case "deployments":
          return fetchDeployments(ctx, { environment: params.environment, status: params.status })
        default:
          throw new Error(`gitlab: unknown resource "${resource}"`)
      }
    }
    let data: Entity[]
    switch (resource) {
      case "commits":
        data = commits.filter((c) => !params.branch || c.branch === params.branch)
        break
      case "merge-requests":
        data = mergeRequests.filter((m) => !params.state || m.state === params.state)
        break
      case "pipelines":
        data = pipelines.filter((p) => !params.branch || p.branch === params.branch)
        break
      case "deployments":
        data = deployments.filter((d) => !params.status || d.status === params.status)
        break
      default:
        throw new Error(`gitlab: unknown resource "${resource}"`)
    }
    return data
  },
})
