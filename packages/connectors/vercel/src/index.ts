import { defineConnector, type Entity } from "@devportal/core"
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
          { key: "project", label: "Project name", example: "storefront-web" },
          { key: "environment", label: "Environment (production|preview)" },
        ],
      },
    ],
    templates: [
      {
        id: "vercel-deployments",
        title: "Vercel deployments",
        description: "Projects, production health and the deployment feed.",
        createdBy: "template",
        widgets: [
          { id: "prod-ready", block: "stat-card", source: { connector: "vercel", resource: "deployments", params: { environment: "production" } }, props: { label: "Production deploys", where: { field: "status", in: ["ready"] }, tone: "success" }, layout: { w: 3 } },
          { id: "building", block: "stat-card", source: { connector: "vercel", resource: "deployments" }, props: { label: "Building", where: { field: "status", in: ["building", "queued"] } }, layout: { w: 3 } },
          { id: "errors", block: "stat-card", source: { connector: "vercel", resource: "deployments" }, props: { label: "Failed deploys", where: { field: "status", in: ["error"] }, tone: "danger" }, layout: { w: 3 } },
          { id: "projects-count", block: "stat-card", source: { connector: "vercel", resource: "projects" }, props: { label: "Projects" }, layout: { w: 3 } },
          { id: "projects", title: "Projects", block: "project-grid", source: { connector: "vercel", resource: "projects" }, layout: { w: 12 } },
          { id: "deployments", title: "Deployments", block: "deployment-list", source: { connector: "vercel", resource: "deployments" }, layout: { w: 12 } },
        ],
      },
    ],
  },

  // TODO(live): call the Vercel REST API when ctx.mode === "live".
  async fetch(resource, params) {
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
