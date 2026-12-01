import { defineConnector, perValue, type Entity } from "@bodash/core"
import { fetchDeployments, fetchProjects, type VercelCtx } from "./live"
import { deployments, projects } from "./mock"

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
            { id: "building", block: "stat-card", source: { connector: "vercel", resource: "deployments" }, props: { label: "Building", where: { field: "status", in: ["building", "queued"] } }, layout: { w: 6 } },
            { id: "errors", block: "stat-card", source: { connector: "vercel", resource: "deployments" }, props: { label: "Failed deploys", where: { field: "status", in: ["error"] }, tone: "danger" }, layout: { w: 6 } },
            { id: "deployments", block: "deployment-list", source: { connector: "vercel", resource: "deployments" }, props: { limit: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          { id: "prod-ready", block: "stat-card", source: { connector: "vercel", resource: "deployments", params: { environment: "production" } }, props: { label: "Production deploys", where: { field: "status", in: ["ready"] }, tone: "success" }, layout: { w: 3 } },
          { id: "building", block: "stat-card", source: { connector: "vercel", resource: "deployments" }, props: { label: "Building", where: { field: "status", in: ["building", "queued"] } }, layout: { w: 3 } },
          { id: "errors", block: "stat-card", source: { connector: "vercel", resource: "deployments" }, props: { label: "Failed deploys", where: { field: "status", in: ["error"] }, tone: "danger" }, layout: { w: 3 } },
          { id: "projects-count", block: "stat-card", source: { connector: "vercel", resource: "projects" }, props: { label: "Projects" }, layout: { w: 3 } },
          { id: "projects", title: "Projects", block: "project-grid", source: { connector: "vercel", resource: "projects" }, layout: { w: 12 } },
          { id: "deployments", title: "Deployments", block: "deployment-list", source: { connector: "vercel", resource: "deployments" }, layout: { w: 12 } },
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
            { id: "ready", block: "stat-card", source: { connector: "vercel", resource: "deployments", params: { environment: "production" } }, props: { label: "Shipped", where: { field: "status", in: ["ready"] }, tone: "success" }, layout: { w: 6 } },
            { id: "failed", block: "stat-card", source: { connector: "vercel", resource: "deployments", params: { environment: "production" } }, props: { label: "Failed", where: { field: "status", in: ["error"] }, tone: "danger" }, layout: { w: 6 } },
            { id: "releases", block: "deployment-list", source: { connector: "vercel", resource: "deployments", params: { environment: "production" } }, props: { limit: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          { id: "ready", block: "stat-card", source: { connector: "vercel", resource: "deployments", params: { environment: "production" } }, props: { label: "Shipped", where: { field: "status", in: ["ready"] }, tone: "success" }, layout: { w: 4 } },
          { id: "failed", block: "stat-card", source: { connector: "vercel", resource: "deployments", params: { environment: "production" } }, props: { label: "Failed", where: { field: "status", in: ["error"] }, tone: "danger" }, layout: { w: 4 } },
          { id: "building", block: "stat-card", source: { connector: "vercel", resource: "deployments", params: { environment: "production" } }, props: { label: "In progress", where: { field: "status", in: ["queued", "building"] }, tone: "warning" }, layout: { w: 4 } },
          { id: "releases", title: "Production deployments", block: "deployment-list", source: { connector: "vercel", resource: "deployments", params: { environment: "production" } }, layout: { w: 12 } },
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
            { id: "count", block: "stat-card", source: { connector: "vercel", resource: "deployments", params: { environment: "preview" } }, props: { label: "Previews" }, layout: { w: 6 } },
            { id: "broken", block: "stat-card", source: { connector: "vercel", resource: "deployments", params: { environment: "preview" } }, props: { label: "Broken previews", where: { field: "status", in: ["error"] }, tone: "danger" }, layout: { w: 6 } },
          ],
        }],
        widgets: [
          { id: "count", block: "stat-card", source: { connector: "vercel", resource: "deployments", params: { environment: "preview" } }, props: { label: "Previews" }, layout: { w: 6 } },
          { id: "broken", block: "stat-card", source: { connector: "vercel", resource: "deployments", params: { environment: "preview" } }, props: { label: "Broken previews", where: { field: "status", in: ["error"] }, tone: "danger" }, layout: { w: 6 } },
          { id: "previews", title: "Previews", block: "deployment-list", source: { connector: "vercel", resource: "deployments", params: { environment: "preview" } }, layout: { w: 12 } },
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
