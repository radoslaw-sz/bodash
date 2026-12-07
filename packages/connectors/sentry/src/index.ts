import { defineConnector, perValue, type Entity, type ViewSpecInput } from "@bodash-app/sdk"
import { DEFAULT_HOST, fetchEnvironments, fetchIssues, fetchProjects, type SentryCtx } from "./live"
import { errors, projects } from "./mock"

// ---- template building blocks ---------------------------------------------------

type Source = NonNullable<ViewSpecInput["widgets"][number]["source"]>
const sn = (resource: string, extra: Partial<Source> = {}): Source => ({ connector: "sentry", resource, ...extra })
const count = (as: string, field?: string, value?: string[]) => ({ op: "count" as const, as, ...(field ? { where: [{ field, op: "in" as const, value: value! }] } : {}) })
const errorColumns = [
  { field: "title", format: "link" },
  { field: "level" },
  { field: "project", format: "text" },
  { field: "events" },
  { field: "users" },
  { field: "lastSeen", label: "Last seen" },
]
const errorRow = { title: { field: "title" }, status: { field: "level" }, subtitle: ["project", "culprit"], aside: [{ field: "events" }, "lastSeen"] }
const newTimeline = { time: "firstSeen", title: { field: "title" }, status: { field: "level" }, detail: ["project", "events"] }
const newSince = (last: string): Source => sn("issues", { range: { field: "firstSeen", last } })

export const sentryConnector = defineConnector({
  manifest: {
    id: "sentry",
    name: "Sentry",
    description: "Sentry errors (grouped issues) and projects.",
    icon: "bug",
    credentialsUrl: "https://sentry.io/settings/account/api/auth-tokens/",
    credentials: [
      {
        key: "token",
        label: "Auth token",
        secret: true,
        required: true,
        placeholder: "sntrys_… / sntryu_…",
        help: "Read-only: an internal integration or personal token with the scopes event:read and org:read.",
      },
      { key: "organization", label: "Organization slug", required: true, placeholder: "acme", help: "The slug in your Sentry URL (sentry.io/organizations/<slug>/)." },
      {
        key: "host",
        label: "Sentry URL",
        kind: "url",
        placeholder: DEFAULT_HOST,
        help: "Optional — a region (https://de.sentry.io, https://us.sentry.io) or a self-hosted instance. Default: https://sentry.io.",
      },
    ],
    detect: {
      files: ["sentry.properties", ".sentryclirc", "sentry.client.config.ts", "sentry.server.config.ts", "sentry.edge.config.ts", "instrumentation-client.ts"],
      dependencies: [
        "@sentry/nextjs", "@sentry/node", "@sentry/react", "@sentry/browser", "@sentry/vue", "@sentry/sveltekit", "@sentry/remix", "@sentry/astro",
        "@sentry/nestjs", "@sentry/react-native", "@sentry/electron", "sentry-sdk", "sentry-ruby", "sentry/sentry",
      ],
      patterns: [
        "SENTRY_DSN / SENTRY_AUTH_TOKEN env variable names",
        "org and project slugs from sentry.properties (defaults.org, defaults.project) or withSentryConfig({ org, project }) — report them as identifiers.org and identifiers.project (the project slug is what BoDash binds a repository by)",
      ],
    },
    resources: [
      {
        id: "issues",
        title: "Errors",
        description:
          "Grouped errors (Sentry issues), newest activity first; refs hold the short id (e.g. WEB-1A2) that commit messages use to resolve an issue. Unresolved by default.",
        entity: "error",
        params: [
          { key: "project", label: "Project slug — filled from the scope's repositories", example: "storefront-web" },
          { key: "environment", label: "Environment name — filled from the sentry:environment scope", example: "production" },
          { key: "status", label: "State: unresolved (default) | resolved | ignored | all", example: "unresolved" },
          { key: "query", label: "Extra Sentry search terms, appended to the state", example: "level:fatal !release:1.2.0" },
        ],
      },
      { id: "projects", title: "Projects", description: "Sentry projects of the organization (slug, platform, dashboard link; created date).", entity: "project" },
    ],
    dimensions: [
      {
        name: "environment",
        label: "Environments",
        allLabel: "All environments",
        description: "Sentry environments of the organization, e.g. 'production' or 'staging' (the SDK's `environment` option). '*' = errors from every environment. Applies to errors (projects ignore it).",
      },
    ],
    templates: [
      {
        id: "sentry-errors",
        title: "Sentry errors",
        description: "What is failing right now: active errors, the loudest ones and how many new ones appear per day.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            {
              id: "kpis",
              block: "stat-row",
              source: sn("issues", { range: { last: "7d" }, transform: { aggregate: [{ op: "count", as: "active" }, count("fatal", "level", ["fatal"])] } }),
              props: { items: [{ field: "active", label: "Active (7d)" }, { field: "fatal", label: "Fatal", tone: "danger" }] },
              layout: { w: 12 },
            },
            { id: "loudest", block: "list", source: sn("issues", { range: { last: "7d" }, transform: { sort: "-events", limit: 3 } }), props: { ...errorRow, limit: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          {
            id: "kpis",
            block: "stat-row",
            source: sn("issues", {
              range: { last: "7d" },
              transform: { aggregate: [{ op: "count", as: "active" }, count("fatal", "level", ["fatal"]), { op: "sum", field: "events", as: "events" }, { op: "sum", field: "users", as: "users" }] },
            }),
            props: {
              items: [
                { field: "active", label: "Active errors (7d)" },
                { field: "fatal", label: "Fatal", tone: "danger" },
                { field: "events", label: "Events" },
                { field: "users", label: "Users affected" },
              ],
            },
            layout: { w: 12 },
          },
          {
            id: "new-per-day",
            title: "New errors per day (14d)",
            block: "chart",
            source: sn("issues", { range: { field: "firstSeen", last: "14d" }, transform: { groupBy: { field: "firstSeen", bucket: "day" }, aggregate: [{ op: "count", as: "new" }] } }),
            props: { type: "bar", series: [{ field: "new", label: "New errors", tone: "danger" }], height: 180 },
            layout: { w: 12 },
          },
          {
            id: "loudest",
            title: "Loudest errors (7d)",
            block: "table",
            source: sn("issues", { range: { last: "7d" }, transform: { sort: "-events", limit: 25 } }),
            props: { columns: errorColumns, pageSize: 10 },
            layout: { w: 12 },
          },
        ],
      },
      {
        id: "sentry-new-errors",
        title: "New errors",
        description: "Errors first seen recently — what the last releases broke.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            {
              id: "new-24h",
              block: "stat",
              source: sn("issues", { range: { field: "firstSeen", last: "1d" }, transform: { aggregate: [{ op: "count", as: "count" }] } }),
              props: { label: "New errors (24h)", value: { field: "count" }, tone: "danger" },
              layout: { w: 12 },
            },
            { id: "newest", block: "timeline", source: sn("issues", { range: { field: "firstSeen", last: "7d" }, transform: { sort: "-firstSeen", limit: 3 } }), props: { ...newTimeline, limit: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          {
            id: "new-24h",
            block: "stat",
            source: sn("issues", { range: { field: "firstSeen", last: "1d" }, transform: { aggregate: [{ op: "count", as: "count" }] } }),
            props: { label: "New errors (24h)", value: { field: "count" }, tone: "danger" },
            layout: { w: 6 },
          },
          {
            id: "new-7d",
            block: "stat",
            source: sn("issues", { range: { field: "firstSeen", last: "7d" }, transform: { aggregate: [{ op: "count", as: "count" }] } }),
            props: { label: "New errors (7d)", value: { field: "count" } },
            layout: { w: 6 },
          },
          {
            id: "newest",
            title: "First seen in the last 7 days",
            block: "timeline",
            source: sn("issues", { range: { field: "firstSeen", last: "7d" }, transform: { sort: "-firstSeen" } }),
            props: { ...newTimeline, limit: 30 },
            layout: { w: 12 },
          },
        ],
      },
    ],
  },

  bind: {
    // The scan's identifiers for Sentry: the project slug (and the org, which lives in the connection).
    repo: perValue((v) => ({ project: v.ids.project ?? v.ids.projectSlug })),
    environment: perValue((v) => ({ environment: v.id })),
  },

  dimensionValues: {
    /** Environments of the organization — the same names across projects, so no `scope`. */
    async environment({ credentials, http }) {
      if (!credentials?.token || !credentials.organization) return []
      const names = await fetchEnvironments({ token: credentials.token, organization: credentials.organization.trim(), host: credentials.host, http: http ?? fetch })
      return names.map((name) => ({ id: name, name }))
    },
  },

  async fetch(resource, params, { credentials, mode, http, hint, range }) {
    if (mode === "live" && credentials?.token) {
      const organization = credentials.organization?.trim()
      if (!organization) throw new Error("Sentry: the organization slug is missing — add it to the connection (Connections › Sentry)")
      const ctx: SentryCtx = { token: credentials.token, organization, host: credentials.host, http: http ?? fetch, all: hint?.pages === "all", range }
      switch (resource) {
        case "issues":
          return fetchIssues(ctx, { project: params.project, environment: params.environment, status: params.status, query: params.query })
        case "projects":
          return fetchProjects(ctx)
        default:
          throw new Error(`sentry: unknown resource "${resource}"`)
      }
    }

    let data: Entity[]
    switch (resource) {
      case "projects":
        data = projects
        break
      case "issues": {
        // Same filters as the live path, as far as sample data allows (`query` is Sentry's own search language — not evaluated).
        const state = params.status ?? "unresolved"
        data = errors.filter(
          (e) => (!params.project || e.project === params.project) && (!params.environment || e.environment === params.environment) && (state === "all" || e.status === (state === "archived" ? "ignored" : state)),
        )
        break
      }
      default:
        throw new Error(`sentry: unknown resource "${resource}"`)
    }
    return data
  },
})
