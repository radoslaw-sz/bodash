import { defineConnector, perValue, type Entity , type ViewSpecInput } from "@bodash-app/sdk"
import { fetchDeployments, fetchProjects, type VercelCtx } from "./live"
import { deployments, projects } from "./mock"

// ---- template building blocks ---------------------------------------------------

type Source = NonNullable<ViewSpecInput["widgets"][number]["source"]>
/** A table in a dashboard card keeps a few columns, so it fits the card without scrolling sideways. */
const cardColumns = <C extends { field: string }>(columns: C[], fields: string[]) => columns.filter((c) => fields.includes(c.field))

const vc = (resource: string, extra: Partial<Source> = {}): Source => ({ connector: "vercel", resource, ...extra })
/** count of rows whose `field` is one of `value` (and, optionally, in one environment). */
const count = (as: string, field: string, value: string[], environment?: string) => ({
  op: "count" as const,
  as,
  where: [{ field, op: "in" as const, value }, ...(environment ? [{ field: "environment", op: "eq" as const, value: environment }] : [])],
})
const deploymentColumns = [
  { field: "status" },
  { field: "project", format: "link" },
  { field: "environment", format: "text" },
  { field: "commitMessage", label: "Commit" },
  { field: "creator", format: "text" },
  { field: "durationSec", label: "Build" },
  { field: "createdAt", label: "Created" },
]
const projectColumns = [
  { field: "name", format: "link" },
  { field: "framework" },
  { field: "repo" },
  { field: "productionUrl", label: "Production", format: "link", href: "productionUrl" },
  { field: "updatedAt", label: "Updated" },
]
const releaseTimeline = { time: "createdAt", title: { field: "commitMessage" }, status: { field: "status" }, detail: ["project", "branch", "creator"] }

export const vercelConnector = defineConnector({
  manifest: {
    id: "vercel",
    name: "Vercel",
    description: "Vercel projects and deployments (production & preview).",
    icon: "triangle",
    credentialsUrl: "https://vercel.com/account/tokens",
    credentials: [
      { key: "token", label: "Access token", secret: true, required: true, placeholder: "vercel_…" },
      { key: "teamId", label: "Team ID", help: "Optional — required for team-owned projects.", placeholder: "team_…" },
    ],
    detect: {
      files: ["vercel.json", ".vercel/project.json"],
      dependencies: ["@vercel/analytics", "@vercel/og", "vercel"],
      patterns: ["Next.js app without other deploy config", "vercel CLI in package scripts / CI"],
    },
    resources: [
      { id: "projects", title: "Projects", description: "All projects with framework and production URL.", entity: "project" },
      {
        id: "deployments",
        title: "Deployments",
        description: "Recent deployments; refs contain the commit SHA and JIRA keys.",
        entity: "deployment",
        params: [
          { key: "project", label: "Project name — filled from the scope's repositories", example: "storefront-web" },
          { key: "environment", label: "Environment (production|preview) — filled from the vercel:target scope" },
        ],
      },
    ],
    dimensions: [
      {
        name: "target",
        label: "Targets",
        allLabel: "All targets",
        description: "Vercel deployment target: 'production' or 'preview'. '*' = both. Applies to deployments (projects ignore it).",
        values: [
          { id: "production", name: "Production" },
          { id: "preview", name: "Preview" },
        ],
      },
    ],
    templates: [
      {
        id: "vercel-deployments",
        title: "Vercel deployments",
        description: "Projects, production health and the deployment feed.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            {
              id: "kpis",
              block: "stat-row",
              source: vc("deployments", { range: { last: "7d" }, transform: { aggregate: [count("building", "status", ["building", "queued"]), count("errors", "status", ["error"])] } }),
              props: { items: [{ field: "building", label: "Building" }, { field: "errors", label: "Failed (7d)", tone: "danger" }] },
              layout: { w: 12 },
            },
            { id: "deployments", block: "table", source: vc("deployments"), props: { columns: cardColumns(deploymentColumns, ["status", "environment", "createdAt"]), pageSize: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          {
            id: "kpis",
            block: "stat-row",
            source: vc("deployments", { range: { last: "7d" }, transform: { aggregate: [count("prod", "status", ["ready"], "production"), count("building", "status", ["building", "queued"]), count("errors", "status", ["error"])] } }),
            props: { items: [{ field: "prod", label: "Production deploys (7d)", tone: "success" }, { field: "building", label: "Building" }, { field: "errors", label: "Failed (7d)", tone: "danger" }] },
            layout: { w: 9 },
          },
          { id: "projects-count", block: "stat", source: vc("projects"), props: { label: "Projects" }, layout: { w: 3 } },
          { id: "projects", title: "Projects", block: "table", source: vc("projects"), props: { columns: projectColumns }, layout: { w: 12 } },
          { id: "deployments", title: "Deployments", block: "table", source: vc("deployments"), props: { columns: deploymentColumns }, layout: { w: 12 } },
        ],
      },
      {
        id: "vercel-production",
        title: "Production releases",
        description: "Production deployments only — what is live and what failed to ship.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            {
              id: "kpis",
              block: "stat-row",
              source: vc("deployments", { params: { environment: "production" }, range: { last: "7d" }, transform: { aggregate: [count("ready", "status", ["ready"]), count("failed", "status", ["error"])] } }),
              props: { items: [{ field: "ready", label: "Shipped (7d)", tone: "success" }, { field: "failed", label: "Failed (7d)", tone: "danger" }] },
              layout: { w: 12 },
            },
            { id: "releases", block: "timeline", source: vc("deployments", { params: { environment: "production" } }), props: { ...releaseTimeline, limit: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          {
            id: "kpis",
            block: "stat-row",
            source: vc("deployments", { params: { environment: "production" }, range: { last: "7d" }, transform: { aggregate: [count("ready", "status", ["ready"]), count("failed", "status", ["error"]), count("building", "status", ["queued", "building"])] } }),
            props: { items: [{ field: "ready", label: "Shipped (7d)", tone: "success" }, { field: "failed", label: "Failed (7d)", tone: "danger" }, { field: "building", label: "In progress", tone: "warning" }] },
            layout: { w: 12 },
          },
          { id: "releases", title: "Production deployments", block: "timeline", source: vc("deployments", { params: { environment: "production" } }), props: { ...releaseTimeline, limit: 20 }, layout: { w: 12 } },
        ],
      },
      {
        id: "vercel-previews",
        title: "Preview deployments",
        description: "Branch previews — handy during code review.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 3 },
          widgets: [
            {
              id: "kpis",
              block: "stat-row",
              source: vc("deployments", { params: { environment: "preview" }, range: { last: "7d" }, transform: { aggregate: [{ op: "count", as: "count" }, count("broken", "status", ["error"])] } }),
              props: { items: [{ field: "count", label: "Previews (7d)" }, { field: "broken", label: "Broken (7d)", tone: "danger" }] },
              layout: { w: 12 },
            },
          ],
        }],
        widgets: [
          {
            id: "kpis",
            block: "stat-row",
            source: vc("deployments", { params: { environment: "preview" }, range: { last: "7d" }, transform: { aggregate: [{ op: "count", as: "count" }, count("broken", "status", ["error"])] } }),
            props: { items: [{ field: "count", label: "Previews (7d)" }, { field: "broken", label: "Broken (7d)", tone: "danger" }] },
            layout: { w: 12 },
          },
          { id: "previews", title: "Previews", block: "table", source: vc("deployments", { params: { environment: "preview" } }), props: { columns: deploymentColumns }, layout: { w: 12 } },
        ],
      },
    ],
  },

  bind: {
    repo: perValue((v) => ({ project: v.ids.project ?? v.ids.projectName })),
    target: perValue((v) => ({ environment: v.id })),
  },

  async fetch(resource, params, { credentials, mode, http, hint, range }) {
    if (mode === "live" && credentials?.token) {
      const ctx: VercelCtx = { token: credentials.token, teamId: credentials.teamId?.trim() || undefined, http: http ?? fetch, all: hint?.pages === "all", range }
      switch (resource) {
        case "projects":
          return fetchProjects(ctx)
        case "deployments":
          return fetchDeployments(ctx, params.project, params.environment)
        default:
          throw new Error(`vercel: unknown resource "${resource}"`)
      }
    }

    let data: Entity[]
    switch (resource) {
      case "projects":
        data = projects
        break
      case "deployments":
        data = deployments.filter(
          (d) => (!params.project || d.project === params.project) && (!params.environment || d.environment === params.environment),
        )
        break
      default:
        throw new Error(`vercel: unknown resource "${resource}"`)
    }
    return data
  },
})
