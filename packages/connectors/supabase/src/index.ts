import { defineConnector, perValue, type Entity, type ViewSpecInput } from "@bodash-app/sdk"
import { fetchMigrations, fetchProjects, type SupabaseCtx } from "./live"
import { migrations, projects } from "./mock"

// ---- template building blocks ---------------------------------------------------

type Source = NonNullable<ViewSpecInput["widgets"][number]["source"]>
const sb = (resource: string, extra: Partial<Source> = {}): Source => ({ connector: "supabase", resource, ...extra })
const projectColumns = [
  { field: "name", format: "link" },
  { field: "productionUrl", label: "API URL", format: "link", href: "productionUrl" },
  { field: "updatedAt", label: "Created" },
]
const migrationTimeline = { time: "createdAt", title: { field: "commitMessage" }, status: { field: "status" }, detail: ["project"] }
const recent = (as: string, last: string): Source => sb("migrations", { range: { last }, transform: { aggregate: [{ op: "count", as }] } })

export const supabaseConnector = defineConnector({
  manifest: {
    id: "supabase",
    name: "Supabase",
    description: "Supabase projects and the database migrations applied to them.",
    icon: "database",
    credentialsUrl: "https://supabase.com/dashboard/account/tokens",
    credentials: [
      {
        key: "accessToken",
        label: "Personal access token",
        secret: true,
        required: true,
        placeholder: "sbp_…",
        help: "Account token for the Management API; it reads every project the account can see.",
      },
    ],
    detect: {
      files: ["supabase/config.toml", "supabase/migrations/*.sql", "supabase/seed.sql"],
      dependencies: ["@supabase/supabase-js", "@supabase/ssr", "@supabase/auth-helpers-nextjs", "supabase"],
      patterns: [
        "SUPABASE_URL / SUPABASE_ANON_KEY env variable names",
        "project ref = the subdomain of <ref>.supabase.co found in non-secret config (report it as identifiers.projectRef)",
      ],
    },
    resources: [
      {
        id: "projects",
        title: "Projects",
        description: "Supabase projects of the account (name, API URL, dashboard link).",
        entity: "project",
        params: [{ key: "project", label: "Project ref or name — filled from the scope's repositories" }],
      },
      {
        id: "migrations",
        title: "Migrations",
        description:
          "Database migrations applied to a project, as deployments: commitMessage = migration name, createdAt = its version timestamp, environment = production, status = ready. Without a project in scope: every project of the account.",
        entity: "deployment",
        params: [{ key: "project", label: "Project ref or name — filled from the scope's repositories", example: "abcdefghijklmnopqrst" }],
      },
    ],
    cache: { ttl: "15m" },
    templates: [
      {
        id: "supabase-migrations",
        title: "Supabase migrations",
        description: "Projects and the history of applied database migrations.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            { id: "recent", block: "stat", source: recent("count", "7d"), props: { label: "Migrations (7d)" }, layout: { w: 12 } },
            { id: "migrations", block: "timeline", source: sb("migrations"), props: { ...migrationTimeline, limit: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          { id: "projects-count", block: "stat", source: sb("projects"), props: { label: "Projects" }, layout: { w: 4 } },
          { id: "recent-7d", block: "stat", source: recent("count", "7d"), props: { label: "Migrations (7d)" }, layout: { w: 4 } },
          { id: "recent-30d", block: "stat", source: recent("count", "30d"), props: { label: "Migrations (30d)" }, layout: { w: 4 } },
          { id: "projects", title: "Projects", block: "table", source: sb("projects"), props: { columns: projectColumns }, layout: { w: 12 } },
          { id: "migrations", title: "Applied migrations", block: "timeline", source: sb("migrations"), props: { ...migrationTimeline, limit: 30 }, layout: { w: 12 } },
        ],
      },
    ],
  },

  bind: {
    repo: perValue((v) => ({ project: v.ids.projectRef ?? v.ids.project })),
  },

  async fetch(resource, params, { credentials, mode, http }) {
    if (mode === "live" && credentials?.accessToken) {
      const ctx: SupabaseCtx = { token: credentials.accessToken, http: http ?? fetch }
      switch (resource) {
        case "projects":
          return fetchProjects(ctx, params.project)
        case "migrations":
          return fetchMigrations(ctx, params.project)
        default:
          throw new Error(`supabase: unknown resource "${resource}"`)
      }
    }

    const match = (ref: string, name: string) => !params.project || params.project === ref || params.project === name
    let data: Entity[]
    switch (resource) {
      case "projects":
        data = projects.filter((p) => match(p.id, p.name))
        break
      case "migrations":
        data = migrations.filter((m) => match(m.refs[0] ?? "", m.project))
        break
      default:
        throw new Error(`supabase: unknown resource "${resource}"`)
    }
    return data
  },
})
