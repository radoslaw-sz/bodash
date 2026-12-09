import type { Catalog } from "../catalog"
import { buildSandboxBlock, sandboxBlockList } from "./build-sandbox-block"
import { buildBlock } from "./build-block"
import { buildConnector } from "./build-connector"
import type { Discovery } from "../discovery"
import { ENTITY_KINDS } from "../entities"
import { isBuiltinKind, TIME_FIELD, type FieldMeta } from "../fields"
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

/** Fields every entity kind has (listed once in the prompts). */
const COMMON_FIELDS = new Set(["id", "provider", "url"])

const fieldLine = (f: FieldMeta) => `${f.name}${f.optional ? "?" : ""}: ${f.type === "enum" && f.values ? `enum(${f.values.join("|")})` : f.type}${f.description ? ` — ${f.description}` : ""}`
const timeFieldOf = (catalog: Catalog, kind: string) => catalog.entityKinds?.[kind]?.timeField ?? (isBuiltinKind(kind) ? TIME_FIELD[kind] : "?")
const kindFields = (catalog: Catalog, kind: string, fields: FieldMeta[]) =>
  `\n**${kind}** (range default: \`${timeFieldOf(catalog, kind)}\`)\n${fields.filter((f) => !COMMON_FIELDS.has(f.name)).map((f) => `- ${fieldLine(f)}`).join("\n")}`
const list = (csv: string) => csv.split(",").map((id) => id.trim()).filter(Boolean)
const kindsCall = (example: string) => `get_prompt('create-view', { kinds: '${example}' })`

/**
 * Fields per entity kind, one line each (`name: type — description`); the common ones once. Compact: create-view has a size budget,
 * so kinds a connector declares get one line each here — their fields come in step two (`kindDetails`).
 */
const fieldList = (catalog: Catalog) => {
  const declared = Object.entries(catalog.entityKinds ?? {}).filter(([, k]) => k.declaredBy)
  const builtin = Object.entries(catalog.fields).filter(([kind]) => !declared.some(([k]) => k === kind))
  const common = builtin[0]?.[1].filter((f) => COMMON_FIELDS.has(f.name)) ?? []
  return [
    `Every kind has ${common.map((f) => `\`${f.name}${f.optional ? "?" : ""}\``).join(", ")} (link to the item at the provider).`,
    ...builtin.map(([kind, fields]) => kindFields(catalog, kind, fields)),
    ...(declared.length
      ? [
          `\nKinds connectors declare — **get their fields before using them**: ${kindsCall(declared[0]![0])}.`,
          ...declared.map(([kind, k]) => `- **${kind}** (${k.declaredBy}; range default: \`${k.timeField}\`) — ${k.description ?? k.title ?? ""}`),
        ]
      : []),
  ].join("\n")
}

/** Step two for declared kinds: their fields. */
function kindDetails(catalog: Catalog, kinds: string[]): string {
  const unknown = kinds.filter((k) => !catalog.fields[k])
  return [
    `# Entity kinds: ${kinds.filter((k) => catalog.fields[k]).join(", ") || "none"}`,
    "Fields widgets may reference (where, groupBy, aggregate, sort, block props).",
    ...(unknown.length ? [`Unknown kinds: ${unknown.join(", ")}. Kinds: ${Object.keys(catalog.fields).join(", ")}.`] : []),
    ...kinds.filter((k) => catalog.fields[k]).map((k) => `${catalog.entityKinds?.[k]?.description ? `${catalog.entityKinds[k]!.description}\n` : ""}${kindFields(catalog, k, catalog.fields[k]!)}`),
  ].join("\n\n")
}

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

/** How the agent gets a block's props: the second step of create-view (and suggest-views). */
const blockDetailsCall = (example: string) => `get_prompt('create-view', { blocks: '${example}' })`

/**
 * The block catalog, step one: what each block is for and which shapes it takes — enough to choose.
 * Props and examples come in step two (`blockDetails`), only for the blocks the agent picked, so the
 * prompt does not grow with every block in the catalog.
 */
const blockCatalog = (catalog: Catalog) =>
  [
    `To choose: what each block shows and which data shape it takes. **Before writing widgets, get the props of the blocks you picked** with \`${blockDetailsCall("table,chart")}\` — their props, formats and an example each. Never guess props.`,
    ...catalog.blocks.map((b) => `### \`${b.id}\` — shapes: ${b.shapes.join(", ")}${Array.isArray(b.accepts) && b.accepts.length ? `; entities: ${b.accepts.join(", ")}` : ""}\n${b.description}`),
  ].join("\n\n")

/** Step two: props (outline), formats and an example of the named blocks. */
function blockDetails(catalog: Catalog, ids: string[]): string {
  const known = new Map(catalog.blocks.map((b) => [b.id, b]))
  const unknown = ids.filter((id) => !known.has(id))
  const found = ids.filter((id) => known.has(id)).map((id) => known.get(id)!)
  return [
    `# Block details: ${found.map((b) => b.id).join(", ") || "none"}`,
    "Props of the blocks you picked for create-view; widgets must use exactly these (BoDash checks them when the view is saved).",
    ...(unknown.length ? [`Unknown block ids: ${unknown.join(", ")}. Blocks: ${[...known.keys()].join(", ")}.`] : []),
    ...(found.length ? [FORMATS_LEGEND] : []),
    ...found.map((b) =>
      [
        `## \`${b.id}\` — shapes: ${b.shapes.join(", ")}`,
        "Props:",
        propsOutline(b.propsSchema),
        ...(b.example ? [`Example props: \`${JSON.stringify(b.example)}\``] : []),
      ].join("\n"),
    ),
  ].join("\n\n")
}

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
A widget's \`source\` can narrow and reshape its data before the block renders it — BoDash runs this server side on every open, so the view stays live. Never put data into a spec, only the recipe.
- \`range\`: time window on one date field — \`{ "last": "30d" }\` (whole days incl. today) or \`{ "since": "-7d", "until": "now" }\`; \`field\` picks the date field (default: the one marked "range default" below, e.g. \`{ "field": "updatedAt", "last": "7d" }\` = PRs active this week). \`where\` bounds on that field narrow what is fetched too (createdAt lt '-3d' → only PRs older than 3 days are paged, oldest first). Connectors page through everything (capped; the widget then warns "truncated") when the result depends on it: a range, a where bound on the range field, or groupBy / aggregate. Otherwise (no range, or only plain filters like status in [failure]) the newest page (~30 items) is read and counts show "N+". **If the user wants the complete result of a filter (all failed runs, every PR with failing checks), add a range** (e.g. \`{ "last": "7d" }\`) — without one the filter only sees the newest items. Prefer short ranges — every page costs API quota.
- \`transform\` (closed set, all optional): \`where\` (all must hold; ops eq, ne, in, nin, lt, lte, gt, gte, contains; date values ISO or relative '-3d'), \`groupBy\` ({ field, bucket: hour|day|week|month for date fields }), \`aggregate\` ([{ op: count|sum|avg|min|max, field (not for count), where (optional, per metric), as }]), \`sort\` ('-field' = descending), \`limit\`.
- The data **shape** follows from the transform: no groupBy → **list** (entities); groupBy + aggregate → **series** (rows \`{ bucket, <as>: number }\`; empty time buckets inside the range are 0); groupBy alone → grouped (no block renders it yet). A block's \`shapes\` must include it.
- Field names must exist (fields below); props that reference fields (table columns, chart series) must name fields of the output — for series that is \`bucket\` and the aggregates' \`as\`.
- Try a source before saving: \`get_resource_data\` with the same \`range\` / \`transform\` returns the shape and rows.

Choosing a block: (1) a catalog block that fits — \`list\` for a feed (commits, runs), \`table\` for columns to compare or a ranking, \`timeline\` for a history, \`grouped-list\` for items under headings (per day, per environment), \`stat\` / \`stat-row\` for KPIs; (2) \`chart\` for anything over time or per category (series; pie / radial for shares of a few categories); (3) a **sandbox block** (block \`sandbox\`) when nothing above can express it — heatmaps, graphs, joins of several sources: reuse a saved one (list below) or write one with \`get_prompt('build-sandbox-block', { id, purpose })\`; (4) a sandbox block that proved itself and is useful for everyone: offer to promote it to the catalog with \`get_prompt('build-block', { id })\` (a PR in the bodash repository; its widgets then switch by themselves). Promoted blocks are catalog blocks below (their widgets carry \`origin\` — keep it). Never invent block ids.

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
  description: "Scan the current repository (discovery): apps, deploy targets and integrations; propose connectors BoDash does not have yet.",
  args: [{ name: "output", description: "'mcp' (default): submit via the submit_scan_result tool; 'stdout': reply with the JSON only (headless CLI)." }],
  render: ({ catalog, discovery, args }) => {
    const stdout = args.output === "stdout"
    const hints = catalog.connectors.map((c) => ({ connector: c.id, name: c.name, detect: c.detect }))
    // Proposals from other repositories' scans: the same service keeps one id, so one connector built from it serves them all.
    const proposed = discovery.connectors.filter((c) => c.status === "proposed").map((c) => ({ id: c.id, name: c.name, identifiers: [...new Set(c.usages.flatMap((u) => Object.keys(u.identifiers)))] }))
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
6. **Proposals**: for every integration whose id is NOT in the list of supported connectors below, add a \`proposals\` entry describing the connector BoDash should get: credentials the user would need (field descriptions only), resources with the entity kind they map to (existing kinds: ${ENTITY_KINDS.join(", ")}; when none describes the data truthfully, name a new kind and describe its fields in \`suggestedEntity\` — the connector will declare it), official docs URL. Do not add proposals for supported connectors.

## Progress reporting (live)
The user watches the scan live in BoDash. If the tool \`report_scan_progress\` is available:
- Call it **immediately when a step finishes, before you start reading files for the next step** — one call per step, never batched or saved for the end, never in parallel with other calls. Reporting all steps at the end defeats the purpose.
- \`step\`: \`repo\` (step 1) → \`apps\` (2) → \`deploy\` (3) → \`integrations\` (4–5) → \`proposals\` (6); \`repoId\` = the \`repo.id\` from step 1 (same in every call and in the final result).
- \`message\`: one sentence; \`findings\`: what this step found, e.g. \`{ "kind": "app", "label": "apps/web", "detail": "Next.js" }\`, \`{ "kind": "integration", "label": "vercel", "detail": ".vercel/project.json" }\`.
- Names and paths only, never secret values. If you have to abort, call it once more with \`error\` set.
If the tool is not available, skip this section.

## Connectors BoDash supports (use exactly these ids)
${json(hints)}
${
  proposed.length
    ? `
## Already proposed in other repositories
The same service found here keeps this id (and these identifier keys), so one connector built from the proposal serves every repository:
${json(proposed)}
`
    : ""
}
## Rules
- NEVER include secrets, tokens, passwords, private keys or full connection strings anywhere — BoDash rejects results that look like secrets.
- One entry per integration id; merge evidence from multiple apps (list them in \`appPaths\`).
- Prefer fewer, well-evidenced integrations over guesses. Put uncertainties in \`notes\`.

## Output — JSON matching this schema
${json(catalog.schemas.scanResult)}

${
  stdout
    ? "Reply with the JSON object only (no prose, no code fence)."
    : `Call the MCP tool \`submit_scan_result\` with \`{ "result": <the object> }\`. If it returns errors, fix them and submit again.
Then tell the user, briefly: which integrations are available in BoDash, which were proposed as new connectors, and that credentials are entered in BoDash (tool \`request_credentials\`), never in the chat.`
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
- With scanned repositories (listed above), leave repo / project params OUT of widget sources: BoDash fills them per repository through each connector. With none scanned there is nothing to fill them from: then name the repository in \`params\` with the connector's own param (under Connector resources, e.g. \`repo: "owner/name"\`) and tell the user a scan binds it properly. Filters (branch, state, environment) always go into params.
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
${blockCatalog(catalog)}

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
  args: [
    { name: "blocks", description: "Block ids, comma-separated (e.g. 'table,chart'): returns only their props and examples — the second step, once you picked blocks" },
    { name: "kinds", description: "Entity kinds a connector declares, comma-separated (e.g. 'acme.email'): returns their fields" },
  ],
  render: ({ catalog, portalUrl, repositories, args }) =>
    args.blocks || args.kinds
      ? [
          ...(args.kinds ? [kindDetails(catalog, list(args.kinds))] : []),
          ...(args.blocks ? [blockDetails(catalog, list(args.blocks))] : []),
        ].join("\n\n")
      : `# Task: build a BoDash view from the user's request

1. Decide which repositories each widget reads (list below): one, several or all (\`"*"\`). Ask if unclear.
2. Pick connector resources that provide the needed entities (catalog below). If none provides the data, tell the user: a connector they already have for that service is extended — \`get_prompt('build-connector', { id: '<its id>', need: '<what is missing>' })\` — never a second connector for the same service; a service only a built-in connector reads gets an own connector (\`<namespace>.<name>\`) only for what it does not cover.
3. Shape the data with \`range\` / \`transform\` when the request needs filtering, grouping or counting, and pick blocks that accept the resulting entities and shape (rules below). If no block fits, say so — do not invent block ids. Then get the props of the picked blocks: ${blockDetailsCall("<id>,<id>")}.
4. Design the view's \`cards\` (rules below): the first card is the main one; add more only when they answer a different question.
5. Build the full ViewSpec (widgets + cards) and call \`create_view\` (or \`get_view\` → \`update_view\` to change an existing one — send the full spec, cards included). Fix any errors it returns and call it again.
6. Put the view on the dashboard: \`update_dashboard\` with \`pin: <view id>\` (+ \`card: <card id>\`, default = the first card) — the main card unless the user said otherwise, extra cards only when asked. Skip this step if the user does not want it on the dashboard. To move or resize cards: \`get_dashboard\` → \`update_dashboard\` with the full \`layout\`.
7. Give the user the link: ${portalUrl}/views/<id> (dashboard: ${portalUrl}/)

## Repositories
${repositories.length ? repositoriesJson(repositories) : "_None scanned yet — name the repository in each widget's `params` (see the scope rules)._"}

${SCOPE_RULES}

${CARD_RULES}

${DATA_RULES}

Entities carry \`refs\` (e.g. JIRA keys in commit messages, commit SHAs on deployments); use them to relate data across connectors.

${VIEW_OUTLINE}

## Blocks
${blockCatalog(catalog)}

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

export const PROMPTS: PromptDefinition[] = [scanRepo, suggestViews, createView, buildConnector, buildBlock, buildSandboxBlock]

export function getPrompt(name: string): PromptDefinition | undefined {
  return PROMPTS.find((p) => p.name === name)
}
