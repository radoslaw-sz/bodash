import { defineConnector } from "@bodash-app/sdk"
import { fetchComponents } from "./status/live"
import { components } from "./status/mock"

/**
 * acme.status — the components of a status page (Atlassian Statuspage format) as monitors.
 * The example connector of a BoDash project: mock data until a connection is added, then the
 * live page, read through ctx.http (never the global fetch).
 */
export default defineConnector({
  manifest: {
    id: "acme.status",
    name: "Acme status page",
    description: "Components of a Statuspage-compatible status page, as monitors (up / degraded / down).",
    icon: "activity",
    credentials: [{ key: "url", label: "Status page URL", kind: "url", required: true, placeholder: "https://status.example.com", help: "The page's base URL; /api/v2/components.json is read." }],
    detect: { patterns: ["a link to a status page (status.<domain>) in the README"] },
    resources: [{ id: "components", title: "Components", description: "Every component of the status page with its current state.", entity: "monitor" }],
    templates: [
      {
        id: "acme-status",
        title: "Status page",
        description: "Which components are down or degraded right now.",
        createdBy: "template",
        cards: [
          {
            id: "summary",
            size: { w: 4, h: 3 },
            widgets: [
              {
                id: "down",
                block: "stat",
                source: { connector: "acme.status", resource: "components", transform: { where: [{ field: "status", op: "in", value: ["down", "degraded"] }], aggregate: [{ op: "count", as: "count" }] } },
                props: { label: "Down or degraded", value: { field: "count" }, tone: "danger" },
              },
            ],
          },
        ],
        widgets: [
          {
            id: "components",
            title: "Components",
            block: "list",
            source: { connector: "acme.status", resource: "components" },
            props: { title: { field: "name" }, status: { field: "status" }, subtitle: ["service"], aside: ["statusSince"] },
            layout: { w: 12 },
          },
        ],
      },
    ],
  },
  async fetch(resource, _params, ctx) {
    if (resource !== "components") return []
    if (ctx.mode === "mock" || !ctx.credentials?.url || !ctx.http) return components()
    return fetchComponents(ctx.credentials.url, ctx.http)
  },
})
