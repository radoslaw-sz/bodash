import type { Catalog } from "../catalog"
import { buildSandboxBlock, sandboxBlockList } from "./build-sandbox-block"
import type { Discovery } from "../discovery"
import { ENTITY_KINDS, type EntityKind } from "../entities"
import { TIME_FIELD } from "../fields"
import type { Repository } from "../repository"
import { INTEGRATION_CATEGORIES, type ScanResult } from "../scan"

/**
 * Prompts served to AI agents. This is where the Portal's "intelligence"
 * lives: the Portal never calls a model, it hands agents precise
 * instructions and validates what they send back.
 */

export interface PromptContext {
  catalog: Catalog
  scans: ScanResult[]
  discovery: Discovery
  repositories: Repository[]
  /** Template ids the user hid — do not propose them again. */
  dismissedViews: string[]
  portalUrl: string
  args: Record<string, string>
}

export interface PromptArg {
  name: string
  description: string
  required?: boolean
}

export interface PromptDefinition {
  name: string
  description: string
  args?: PromptArg[]
  render(ctx: PromptContext): string
}

const json = (v: unknown) => "```json\n" + JSON.stringify(v, null, 2) + "\n```"

/** Fields per entity kind, one line each: `name: type — description`. */
const fieldList = (catalog: Catalog) =>
  json(
    Object.fromEntries(
      Object.entries(catalog.fields).map(([kind, fields]) => [
        kind,
        fields.map(
          (f) =>
            `${f.name}${f.optional ? "?" : ""}: ${f.type === "enum" && f.values ? `enum(${f.values.join("|")})` : f.type}${f.description ? ` — ${f.description}` : ""}${f.name === TIME_FIELD[kind as EntityKind] ? " (range default)" : ""}`,
        ),
      ]),
    ),
  )

type JsonSchema = {
  type?: string | string[]
  anyOf?: JsonSchema[]
  enum?: unknown[]
  const?: unknown
  items?: JsonSchema
  properties?: Record<string, JsonSchema>
  required?: string[]
  additionalProperties?: JsonSchema | boolean
  default?: unknown
  description?: string
}

/** A JSON schema as a compact TypeScript-like type; nested descriptions only when short. */
function typeOf(s: JsonSchema): string {
  if (s.anyOf) return s.anyOf.map(typeOf).join(" | ")
  if (s.enum) {
    // The formatter and tone sets are named once in the legend.
    if (s.enum.includes("relative") && s.enum.includes("avatar")) return "Format"
    if (["neutral", "success", "danger", "warning", "info"].every((t) => s.enum!.includes(t)) && s.enum.length === 5) return "Tone"
    return s.enum.map((v) => JSON.stringify(v)).join(" | ")
  }
  if (s.const !== undefined) return JSON.stringify(s.const)
  if (s.type === "array") {
    const item = typeOf(s.items ?? {})
    return item.includes(" | ") ? `(${item})[]` : `${item}[]`
  }
  if (s.properties) {
    const req = new Set(s.required ?? [])
    const fields = Object.entries(s.properties).map(([k, v]) => {
      const note = v.description && v.description.length <= 90 ? ` /* ${v.description} */` : ""
      return `${k}${req.has(k) ? "" : "?"}: ${typeOf(v)}${v.default !== undefined ? ` = ${JSON.stringify(v.default)}` : ""}${note}`
    })
    return `{ ${fields.join("; ")} }`
  }
  if (s.type === "object" && s.additionalProperties && typeof s.additionalProperties === "object") return `Record<string, ${typeOf(s.additionalProperties)}>`
  return Array.isArray(s.type) ? s.type.join(" | ") : (s.type ?? "unknown")
}

/** A block's props, one line per prop: `name?: type = default — description`. */
export function propsOutline(schema: unknown): string {
  const s = schema as JsonSchema
  const req = new Set(s.required ?? [])
  return Object.entries(s.properties ?? {})
    .map(([k, v]) => `  ${k}${req.has(k) ? "" : "?"}: ${typeOf({ ...v, description: undefined })}${v.default !== undefined ? ` = ${JSON.stringify(v.default)}` : ""}${v.description ? ` — ${v.description}` : ""}`)
    .join("\n")
}

const FORMATS_LEGEND =
  "Format (\`format\` in props): text; number; date ('Nov 30'); relative ('3d ago'); duration (seconds → '2m 5s'); link (text linking to the \`href\` field, default 'url'); badge (status pill; colour from \`tones\`: value → Tone, else the usual status colours); Tone = neutral | success | danger | warning | info; avatar (user login with picture); code (monospace, e.g. SHAs). Default follows the field type: date → relative, duration → duration, user → avatar, enum → badge, url → link, number → number."

const blockList = (catalog: Catalog) =>
  [
    FORMATS_LEGEND,
    ...catalog.blocks.map((b) =>
      [
        `### \`${b.id}\` — shapes: ${b.shapes.join(", ")}${Array.isArray(b.accepts) && b.accepts.length ? `; entities: ${b.accepts.join(", ")}` : ""}`,
        b.description,
        "Props:",
        propsOutline(b.propsSchema),
        ...(b.example ? [`Example props: \`${JSON.stringify(b.example)}\``] : []),
      ].join("\n"),
    ),
  ].join("\n\n")

/** ViewSpec in brief — the full JSON schema travels with the create_view / update_view tools (and list_catalog). */
const VIEW_OUTLINE = `## ViewSpec (outline; the \`create_view\` tool carries the full JSON schema)
\`\`\`
{
  id: "kebab-case", title, description?,
  scope?: { repo?: "*" | [repository ids], connection?: "*" | [ids], "<connector>:<dimension>"?: "*" | [ids] },
  widgets: [{
    id, title?, block: "<block id>", layout?: { w: 1-12 },
    source?: {
      connector, resource, params?: { key: "value" },   // filters only; repo / project come from scope
      scope?: { ... },                                   // replaces the view's scope per dimension
      range?: { field?, last? | since?, until? },
      transform?: { where?, groupBy?, aggregate?, sort?, limit? },
      refresh?: { ttl: "5m" }                            // how long data stays fresh (default per connector)
    },
    props?: { ...the block's props },
    requires?: ["<capability>"]
  }],
  cards?: [{ id: "kebab-case", title?, widgets: [1-3 compact widgets], size?: { w: 1-12, h: 1-12 } }]
}
\`\`\``

const DATA_RULES = `## Shaping data (range, transform)
A widget's \`source\` can narrow and reshape its data before the block renders it — the Portal runs this server side on every open, so the view stays live. Never put data into a spec, only the recipe.
- \`range\`: time window on one date field — \`{ "last": "30d" }\` (whole days incl. today) or \`{ "since": "-7d", "until": "now" }\`; \`field\` picks the date field (default: the one marked "range default" below, e.g. \`{ "field": "updatedAt", "last": "7d" }\` = PRs active this week). \`where\` bounds on that field narrow what is fetched too (createdAt lt '-3d' → only PRs older than 3 days are paged, oldest first). Connectors page through everything (capped; the widget then warns "truncated") when the result depends on it: a range, a where bound on the range field, or groupBy / aggregate. Otherwise (no range, or only plain filters like status in [failure]) the newest page (~30 items) is read and counts show "N+". **If the user wants the complete result of a filter (all failed runs, every PR with failing checks), add a range** (e.g. \`{ "last": "7d" }\`) — without one the filter only sees the newest items. Prefer short ranges — every page costs API quota.
- \`transform\` (closed set, all optional): \`where\` (all must hold; ops eq, ne, in, nin, lt, lte, gt, gte, contains; date values ISO or relative '-3d'), \`groupBy\` ({ field, bucket: hour|day|week|month for date fields }), \`aggregate\` ([{ op: count|sum|avg|min|max, field (not for count), where (optional, per metric), as }]), \`sort\` ('-field' = descending), \`limit\`.
- The data **shape** follows from the transform: no groupBy → **list** (entities); groupBy + aggregate → **series** (rows \`{ bucket, <as>: number }\`; empty time buckets inside the range are 0); groupBy alone → grouped (no block renders it yet). A block's \`shapes\` must include it.
- Field names must exist (fields below); props that reference fields (table columns, chart series) must name fields of the output — for series that is \`bucket\` and the aggregates' \`as\`.
- Try a source before saving: \`get_resource_data\` with the same \`range\` / \`transform\` returns the shape and rows.

Choosing a block: (1) a catalog block that fits — \`list\` for a feed (commits, runs), \`table\` for columns to compare or a ranking, \`timeline\` for a history, \`grouped-list\` for items under headings (per day, per environment), \`stat\` / \`stat-row\` for KPIs; (2) \`chart\` for anything over time or per category (series; pie / radial for shares of a few categories); (3) a **sandbox block** (block \`sandbox\`) when nothing above can express it — heatmaps, graphs, joins of several sources: reuse a saved one (list below) or write one with \`get_prompt('build-sandbox-block', { id, purpose })\`; (4) if it is useful for everyone, offer to promote it to the catalog with \`get_prompt('build-block', { id, purpose })\` (a PR in the bodash repository). Never invent block ids. Each block below has an \`example\` of its props.

Examples:
- PRs open longer than 3 days: \`{ "connector": "github", "resource": "pull-requests", "params": { "state": "open" }, "transform": { "where": [{ "field": "createdAt", "op": "lt", "value": "-3d" }], "sort": "createdAt" } }\` + block \`table\` with columns title (link), author, createdAt (relative), checks (badge).
- Commits per day, last 30 days: \`{ "connector": "github", "resource": "commits", "range": { "last": "30d" }, "transform": { "groupBy": { "field": "timestamp", "bucket": "day" }, "aggregate": [{ "op": "count", "as": "commits" }] } }\` + block \`chart\` \`{ "type": "bar", "series": [{ "field": "commits", "label": "Commits" }] }\`.
- Successful vs failed runs per day: aggregate \`[{ "op": "count", "as": "ok", "where": [{ "field": "status", "op": "eq", "value": "success" }] }, { "op": "count", "as": "failed", "where": [{ "field": "status", "op": "eq", "value": "failure" }] }]\` + chart \`stacked: true\` with tones success / danger.`

const CATEGORY_GUIDE: Record<(typeof INTEGRATION_CATEGORIES)[number], string> = {
  vcs: "git hosting from remotes (GitHub, GitLab, Bitbucket, Azure DevOps)",
  ci: ".github/workflows, .gitlab-ci.yml, .circleci/, Jenkinsfile, azure-pipelines.yml, bitbucket-pipelines.yml, buildkite",
  deploy: "vercel.json/.vercel, netlify.toml, fly.toml, render.yaml, railway.json, app.yaml, Procfile, Dockerfile + registry push in CI, k8s/helm charts, argocd",
  cloud: "serverless.yml, cdk.json, *.tf (provider blocks), pulumi, sam template.yaml, AWS/GCP/Azure SDK dependencies",
  issues: "issue keys in commit subjects / branch names. Keys like ABC-123 → report `jira` (low confidence if nothing else confirms it; medium+ with atlassian.net links, jira config or Jira GitHub Actions) unless linear.app links / Linear config point to `linear`. #123 references with GitHub remote → `github` already covers it. Put the project keys in identifiers.projectKeys",
  monitoring: "Sentry (@sentry/*, sentry.properties), Datadog (dd-trace), New Relic, OpenTelemetry exporters, Grafana, PagerDuty/Opsgenie",
  analytics: "PostHog, Segment, Amplitude, Mixpanel, Google Analytics, @vercel/analytics",
  "feature-flags": "LaunchDarkly, Unleash, GrowthBook, Flagsmith, Statsig",
  database: "Prisma/Drizzle schema providers, Supabase, PlanetScale, Neon, MongoDB Atlas, Redis/Upstash, docker-compose services",
  other: "anything else the team clearly depends on (Stripe, Auth0/Clerk, Algolia, Contentful…)",
}

const scanRepo: PromptDefinition = {
  name: "scan-repo",
  description: "Scan the current repository (discovery): apps, deploy targets and integrations; propose connectors the Portal does not have yet.",
  args: [{ name: "output", description: "'mcp' (default): submit via the submit_scan_result tool; 'stdout': reply with the JSON only (headless CLI)." }],
  render: ({ catalog, args }) => {
    const stdout = args.output === "stdout"
    const hints = catalog.connectors.map((c) => ({ connector: c.id, name: c.name, detect: c.detect }))
    return `# Task: discovery scan of this repository for BoDash

BoDash is a developer dashboard configured by AI agents. It does not run AI itself — you do the scan and report a structured result.
Scan the repository in your current working directory **locally and read-only**.

## Allowed actions
- Read / Glob / Grep files (skip node_modules, vendor, dist, build, .next, .git internals).
- Read-only git: \`git remote -v\`, \`git symbolic-ref refs/remotes/origin/HEAD\` (or \`git branch --show-current\`), \`git rev-parse HEAD\`, \`git log --format=%s -n 300\`, \`git branch -a\`, \`git ls-files\`. Use single commands (no pipes or \`&&\`); other shell commands may be denied.
- Do not modify files, do not install anything, do not call external APIs, never print or copy values of secrets (.env files: look at variable NAMES only).

## Steps
1. **Repo**: remotes, default branch, \`git rev-parse HEAD\` → \`repo.headSha\`. \`repo.id\` = origin URL normalized to \`host/owner/name\` (e.g. \`git@github.com:acme/shop.git\` → \`github.com/acme/shop\`); no remote → directory name.
2. **Apps**: every deployable unit (monorepo workspaces: package.json workspaces, pnpm-workspace.yaml, turbo.json, nx.json, go.work, Cargo workspaces…). Record path, framework, language. Libraries that are not deployed are not apps.
3. **Deploy targets** per app: config files, CI deploy jobs, package scripts, Dockerfiles, IaC, README.
4. **Integrations** by category — check each:
${INTEGRATION_CATEGORIES.map((c) => `   - \`${c}\`: ${CATEGORY_GUIDE[c]}`).join("\n")}
5. For each integration collect concrete \`evidence\` (path + what you found) and public \`identifiers\` that help configure it later (project ids from .vercel/project.json, org/owner, AWS region / stack names, Jira project keys, Sentry org/project slugs). Confidence: high = explicit config; medium = indirect (dependency, CI step); low = heuristic (commit message patterns).
6. **Proposals**: for every integration whose id is NOT in the list of supported connectors below, add a \`proposals\` entry describing the connector BoDash should get: credentials the user would need (field descriptions only), resources with the entity kind they map to (existing kinds: ${ENTITY_KINDS.join(", ")}), official docs URL. Do not add proposals for supported connectors.

## Progress reporting (live)
The user watches the scan live in the Portal. If the tool \`report_scan_progress\` is available:
- Call it **immediately when a step finishes, before you start reading files for the next step** — one call per step, never batched or saved for the end, never in parallel with other calls. Reporting all steps at the end defeats the purpose.
- \`step\`: \`repo\` (step 1) → \`apps\` (2) → \`deploy\` (3) → \`integrations\` (4–5) → \`proposals\` (6); \`repoId\` = the \`repo.id\` from step 1 (same in every call and in the final result).
- \`message\`: one sentence; \`findings\`: what this step found, e.g. \`{ "kind": "app", "label": "apps/web", "detail": "Next.js" }\`, \`{ "kind": "integration", "label": "vercel", "detail": ".vercel/project.json" }\`.
- Names and paths only, never secret values. If you have to abort, call it once more with \`error\` set.
If the tool is not available, skip this section.

## Connectors the Portal supports (use exactly these ids)
${json(hints)}

## Rules
- NEVER include secrets, tokens, passwords, private keys or full connection strings anywhere — the Portal rejects results that look like secrets.
- One entry per integration id; merge evidence from multiple apps (list them in \`appPaths\`).
- Prefer fewer, well-evidenced integrations over guesses. Put uncertainties in \`notes\`.

## Output — JSON matching this schema
${json(catalog.schemas.scanResult)}

${
  stdout
    ? "Reply with the JSON object only (no prose, no code fence)."
    : `Call the MCP tool \`submit_scan_result\` with \`{ "result": <the object> }\`. If it returns errors, fix them and submit again.
Then tell the user, briefly: which integrations are available in the Portal, which were proposed as new connectors, and that credentials are entered in the Portal (tool \`request_credentials\`), never in the chat.`
}`
  },
}

const repositoriesJson = (repositories: Repository[]) =>
  json(
    repositories.map((r) => ({
      id: r.id,
      name: r.name,
      integrations: r.integrations,
      bindings: r.bindings,
    })),
  )

const SCOPE_RULES = `## Scope (what a widget reads from)
- A scope is a map of dimensions, each \`"*"\` or a list of ids: \`repo\` (repository ids from the list above) and \`connection\` (accounts such as \`github:default\` — leave it out; each repository's \`bindings\` already say which connection reads it).
- \`source.scope\` on a widget, e.g. \`{ "repo": ["github.com/acme/api"] }\`. Several repositories → their data is merged into one widget (entities carry \`repo\` / \`project\`).
- \`scope\` on the view is the default: each dimension a widget sets replaces the view's for that dimension; a dimension set nowhere = \`"*"\`.
- Native dimensions \`<connector>:<name>\` come from a connector's \`dimensions\` in the catalog (e.g. \`vercel:target\`: production / preview, \`github:workflow\`: workflow files like \`ci.yml\`). They filter only that connector's resources that take the matching param; other widgets ignore them (and say so). Prefer them over hard-coding the same filter in \`params\`.
- A view may mix repositories (e.g. "open PRs across all repos" next to "deployments of the storefront") — pick the scope per widget.
- Leave repo / project params OUT of widget sources: the Portal fills them per repository through each connector. Filters (branch, state, environment) go into params.
- \`widget.requires\` lists capabilities beyond reading the source (e.g. \`pipeline-run:write\`); the widget stays hidden until a connected integration provides them. Do not add it for plain read widgets.`

const CARD_RULES = `## Cards (short versions on the main dashboard)
- Every view should define \`cards\`: one or more cards, each 1–3 compact widgets that answer "is anything wrong / what's new" at a glance — \`stat\` / \`stat-row\`, lists or tables with a small \`limit\` / \`pageSize\` (≤5). Same source rules as the view's widgets; \`layout.w\` is relative to the card (stat 6, stat-row and lists 12).
- Each card has a kebab-case \`id\` unique within the view (the first is usually \`summary\`) and, for extra cards, a short \`title\` (e.g. "Failures") shown after the view title. The first card is the main one; add more only when they answer a different question (e.g. health vs. recent activity).
- \`size\` is the card's initial size on the dashboard grid (12 columns, rows of ~80px), e.g. \`{ w: 4, h: 4 }\`; wide tables \`{ w: 6, h: 5 }\`.
- Without \`cards\` the dashboard shows the view's \`stat\` / \`stat-row\` widgets, or its first widget.
- A view is not on the dashboard by itself: after creating it, pin its main card with \`update_dashboard\` (\`pin\` + \`card\`; without \`card\` the first one) unless the user does not want it there. Several cards of one view can be pinned.`

const suggestViews: PromptDefinition = {
  name: "suggest-views",
  description: "Propose and create initial dashboard views based on discovery (all scanned repos) and available blocks.",
  render: ({ catalog, discovery, repositories, dismissedViews }) => `# Task: propose BoDash views

Based on the discovery result and the catalog below, propose 2–4 views that would be most useful for this team — per repository or across repositories, whatever fits the question a view answers.
Prefer connectors with status "connected"; widgets on "not-connected" connectors render sample data until the user connects them. Connector templates (ids under \`templates\`) are a good starting point; the user hid these templates, do not propose them again: ${dismissedViews.length ? dismissedViews.join(", ") : "none"}.

## Repositories
${repositories.length ? repositoriesJson(repositories) : "_No scan yet — run the `scan-repo` prompt first._"}

## Discovery (all scanned repos)
${
  discovery.connectors.length
    ? json({
        connectors: discovery.connectors
          .filter((c) => !c.dismissed)
          .map((c) => ({
            id: c.id,
            status: c.status,
            usages: c.usages.map((u) => ({ repo: u.repoId, apps: u.appPaths, identifiers: u.identifiers })),
          })),
      })
    : "_Nothing discovered yet._"
}

## Connectors (id, status, capabilities, resources, templates)
${json(catalog.connectors.map((c) => ({ id: c.id, status: c.status, capabilities: c.capabilities, templates: c.templates, resources: c.resources.map((r) => ({ id: r.id, entity: r.entity, params: r.params?.map((p) => p.key) })) })))}

## Blocks
${blockList(catalog)}

## Saved sandbox blocks
Use with \`{ "block": "sandbox", "source": <input main>, "sources": { "<input>": … }, "props": { "blockId", "version", "props": { … } } }\` (version pinned).
${sandboxBlockList(catalog, 10)}

## Entity fields
${fieldList(catalog)}

${SCOPE_RULES}

${CARD_RULES}

${DATA_RULES}

## Rules
- Only connectors present in the catalog can be used; "proposed" connectors do not exist yet — mention them as a next step instead.
- A widget's block must accept the entity kind of its source resource and the shape its transform produces.
- Widths are in a 12-column grid (stat 3, lists 6, tables and stat-row 12).
- Show the proposal to the user first; create views only after they agree, using the MCP tool \`create_view\` (ViewSpec JSON schema: see \`list_catalog\`).`,
}

const createView: PromptDefinition = {
  name: "create-view",
  description: "Rules for turning a user request (e.g. 'show JIRA tasks linked to commits') into a ViewSpec.",
  render: ({ catalog, portalUrl, repositories }) => `# Task: build a BoDash view from the user's request

1. Decide which repositories each widget reads (list below): one, several or all (\`"*"\`). Ask if unclear.
2. Pick connector resources that provide the needed entities (catalog below).
3. Shape the data with \`range\` / \`transform\` when the request needs filtering, grouping or counting, and pick blocks that accept the resulting entities and shape (rules below). If no block fits, say so — do not invent block ids.
4. Design the view's \`cards\` (rules below): the first card is the main one; add more only when they answer a different question.
5. Build the full ViewSpec (widgets + cards) and call \`create_view\` (or \`get_view\` → \`update_view\` to change an existing one — send the full spec, cards included). Fix any errors it returns and call it again.
6. Put the view on the dashboard: \`update_dashboard\` with \`pin: <view id>\` (+ \`card: <card id>\`, default = the first card) — the main card unless the user said otherwise, extra cards only when asked. Skip this step if the user does not want it on the dashboard. To move or resize cards: \`get_dashboard\` → \`update_dashboard\` with the full \`layout\`.
7. Give the user the link: ${portalUrl}/views/<id> (dashboard: ${portalUrl}/)

## Repositories
${repositories.length ? repositoriesJson(repositories) : "_None scanned yet — widgets only work with explicit params (e.g. repo: owner/name)._"}

${SCOPE_RULES}

${CARD_RULES}

${DATA_RULES}

Entities carry \`refs\` (e.g. JIRA keys in commit messages, commit SHAs on deployments); use them to relate data across connectors.

${VIEW_OUTLINE}

## Blocks
${blockList(catalog)}

## Saved sandbox blocks
Use with \`{ "block": "sandbox", "source": <input main>, "sources": { "<input>": … }, "props": { "blockId", "version", "props": { … } } }\` (version pinned).
${sandboxBlockList(catalog, 10)}

## Entity fields
${fieldList(catalog)}

## Connector resources
${json(catalog.connectors.flatMap((c) => c.resources.map((r) => ({ connector: c.id, resource: r.id, entity: r.entity, params: r.params }))))}

## Capabilities per connector
${json(Object.fromEntries(catalog.connectors.map((c) => [c.id, c.capabilities])))}`,
}

const buildConnector: PromptDefinition = {
  name: "build-connector",
  description: "Scaffold a new connector package from a proposal found during discovery. Run inside the bodash repository.",
  args: [{ name: "id", description: "Proposed connector id, e.g. 'aws' or 'jira'", required: true }],
  render: ({ discovery, catalog, args }) => {
    const id = args.id ?? ""
    const entry = discovery.connectors.find((c) => c.id === id)
    if (catalog.connectors.some((c) => c.id === id)) return `Connector "${id}" already exists in the Portal — nothing to build.`
    if (!entry?.proposal) {
      const proposed = discovery.connectors.filter((c) => c.proposal).map((c) => c.id)
      return `No proposal for connector "${id}". Proposed connectors: ${proposed.length ? proposed.join(", ") : "none — run the scan-repo prompt first"}.`
    }
    const pkg = `packages/connectors/${id}`
    return `# Task: build the "${entry.proposal.name}" connector for BoDash

You must be in the bodash repository (it contains \`packages/connectors/\`). If not, stop and tell the user to run this from the bodash repo.

## Proposal (from discovery)
${json(entry.proposal)}

## Where it is used (evidence and public identifiers from scanned repos)
${json(entry.usages.map((u) => ({ repo: u.repoId, apps: u.appPaths, identifiers: u.identifiers, evidence: u.evidence })))}

## Steps
1. Read \`packages/connectors/vercel\` as the reference implementation (package.json, tsconfig.json, src/index.ts, src/live.ts, src/mock.ts) and \`packages/core/src/connector.ts\` / \`entities.ts\` for the contracts.
2. Create \`${pkg}\` (package name \`@bodash/connector-${id}\`) with \`defineConnector({ manifest, bind, fetch })\`:
   - \`manifest.id = "${id}"\`, credentials from the proposal, \`credentialsUrl\`.
   - \`detect\`: files / dependencies / patterns based on the evidence above, so future scans recognise it.
   - \`resources\` mapped onto existing entity kinds (${ENTITY_KINDS.join(", ")}). If a resource needs a new kind, stop and propose the entity schema to the user first.
   - Realistic mock data in \`src/mock.ts\` (use the identifiers above for names); fill \`refs\` with cross-system ids (commit SHAs, issue keys).
   - One view template using existing blocks.
   - Native dimensions (optional): things only this provider has that users filter by (projects, environments, queues). Declare \`manifest.dimensions\` (name, label, allLabel, description, fixed \`values\` or a \`dimensionValues[name]\` loader through \`ctx.http\`; \`dependsOn: ["repo"]\` when values depend on the picked repositories) and \`bind[name]\` mapping a value onto a resource param. Pick a dimension whose "*" means "no filter".
   - \`bind.repo\`: map a scanned repository onto the resource params, usually \`perValue((v) => ({ project: v.ids.project }))\` (\`v.ids\` = the scan's identifiers for this connector). Batch several repositories into one query only when the API supports it.
   - \`fetch\` calls the real API from \`src/live.ts\` when \`ctx.mode === "live"\` (credentials saved) and serves mocks otherwise; API docs: (${entry.proposal.docsUrl ?? "see docs"}). Fetch one page per call and return \`{ data, truncated }\` — \`truncated: true\` when the API announces more (next link / cursor), so stat cards show "30+" instead of a wrong count. Make every HTTP call through \`ctx.http\` (not the global \`fetch\`) — it shares a cache per connection, revalidates with ETag, rate-limits and enforces the widget's request budget; never swallow a \`QueryBudgetError\` (\`isQueryBudgetError\`). Per-item detail requests (N+1) only for the first \`ctx.hint.limit\` items.
3. Register it: \`apps/portal/lib/plugins.ts\`, \`transpilePackages\` in \`apps/portal/next.config.ts\`, dependency in \`apps/portal/package.json\`, then \`pnpm install\`.
4. Run \`pnpm typecheck\` and fix errors.
5. Tell the user the connector now shows as "available" in the Portal (Integrations, and the repository on Repositories) and they can enter credentials there.`
  },
}

const buildBlock: PromptDefinition = {
  name: "build-block",
  description: "Add a UI block to the catalog when no existing block (with a transform) can show what the user needs. Run inside the bodash repository; ends with a pull request.",
  args: [
    { name: "id", description: "Block id, kebab-case, e.g. 'heatmap'", required: true },
    { name: "purpose", description: "What the block shows and for which views, e.g. 'commits per weekday × hour'" },
  ],
  render: ({ catalog, args }) => {
    const id = args.id ?? "<id>"
    return `# Task: add the \`${id}\` block to BoDash

Purpose: ${args.purpose ?? "(ask the user what it should show)"}

## 1. Check first
If this block exists as a sandbox block (\`get_sandbox_block\` { id }), start from its code, props schema, inputs and examples: the catalog block is its reviewed, tested version (a sandbox widget then switches to the new block id).

A new block is code that every user runs. Before writing one, check that no existing block plus a \`source.transform\` (where, groupBy with time buckets, aggregate, sort, limit) can express it — the catalog is below. Formatting differences (columns, labels, tones) are props, not new blocks. If something close exists, propose that instead and stop.

## 2. Write the block
Create \`packages/ui-blocks/src/blocks/${id}.block.tsx\` with \`export default defineBlock({ manifest, Component })\` (see \`table.block.tsx\`, \`list.block.tsx\`, \`stat-row.block.tsx\`):
- \`manifest.id\` = "${id}", \`title\`, and a \`description\` written for an AI choosing blocks: when to use it, which transform/shape it needs, what not to use it for.
- \`shapes\`: the data shapes it renders (list | grouped | series); \`accepts\`: entity kinds for lists, or "any".
- \`props\`: a zod object; describe every prop (\`.describe()\`), give defaults. Reference data fields by name (strings), never hard-code entity fields.
- \`fieldRefs(props)\`: every field name the props point at — the Portal validates them against the source's output.
- \`examples\`: at least one { name, props, shape?, rows } with small data from \`src/fixtures.ts\` (add fixtures there if needed).
- \`Component\` gets { rows, data, shape, props, truncated }: render only — no fetching, no timers, no browser APIs on the server. Use \`@bodash/ui\` (shadcn) components, theme tokens (\`text-muted-foreground\`, tones via \`formatters.tsx\` / \`format.tsx\`) and the formatters (\`FormattedValue\`, \`formatText\`). Charts: shadcn charts in a "use client" file like \`chart-view.tsx\`.

## 3. Register and test
\`\`\`
pnpm --filter @bodash/ui-blocks gen          # registers src/blocks/*.block.tsx
pnpm --filter @bodash/ui-blocks test -- -u   # writes the new block's snapshots
pnpm typecheck && pnpm test && pnpm lint
\`\`\`
Open the snapshot and check the markup makes sense. Then try it: create a view with the block through \`create_view\` and look at it in the Portal.

## 4. Pull request
Create a branch \`block/${id}\`, commit the block, fixtures and snapshot, and open a PR with \`gh pr create\`: what it shows, an example widget spec, and a screenshot.

## Existing blocks
${json(catalog.blocks.map((b) => ({ id: b.id, shapes: b.shapes, description: b.description })))}`
  },
}

export const PROMPTS: PromptDefinition[] = [scanRepo, suggestViews, createView, buildConnector, buildBlock, buildSandboxBlock]

export function getPrompt(name: string): PromptDefinition | undefined {
  return PROMPTS.find((p) => p.name === name)
}
