import { ENTITY_KINDS } from "../entities"
import { TIME_FIELD } from "../fields"
import type { PromptDefinition } from "./index"

/**
 * build-connector: Claude Code adds a connector package to the bodash
 * repository — from a proposal found during discovery, or for any service the
 * user names. The Portal's part is deterministic: the connector contract
 * (`connector.ts`), `ctx.http` (cache, budget, SSRF guard), the
 * `describeConnectorSources` test and template validation.
 */

const json = (v: unknown) => "```json\n" + JSON.stringify(v, null, 2) + "\n```"

export const buildConnector: PromptDefinition = {
  name: "build-connector",
  description: "Scaffold a new connector package — from a proposal found during discovery, or for any service the user names. Run inside the bodash repository.",
  args: [{ name: "id", description: "Connector id — a proposed one, or any service to build for, e.g. 'aws' or 'jira'", required: true }],
  render: ({ discovery, catalog, args }) => {
    const id = args.id ?? ""
    if (!id) return `Pass the id of the service to build a connector for, e.g. get_prompt('build-connector', { id: 'jira' }).`
    if (catalog.connectors.some((c) => c.id === id)) return `Connector "${id}" already exists in BoDash — nothing to build.`
    const entry = discovery.connectors.find((c) => c.id === id)
    // No proposal from a scan: the user asked for this service directly — the agent works out the proposal itself.
    const proposal = entry?.proposal ?? { id, name: id, description: `Requested by the user (no repository scan found it).`, docsUrl: undefined }
    const pkg = `packages/connectors/${id}`
    const usages = (entry?.usages ?? []).map((u) => ({ repo: u.repoId, apps: u.appPaths, identifiers: u.identifiers, evidence: u.evidence }))
    return `# Task: build the "${proposal.name}" connector for BoDash

You must be in the bodash repository (it contains \`packages/connectors/\`). If not, stop and tell the user to run this from the bodash repo.

A connector maps a provider's API onto BoDash's entities. It only **reads**; it never stores data and never sees a secret except through \`ctx.credentials\`. Widgets store a recipe (resource + params + range + transform); BoDash fetches through the connector, filters by the range, transforms and caches. The connector's job: the right requests, complete pages, correct fields.

## Proposal ${entry?.proposal ? "(from discovery)" : "(requested directly — not found in a scan)"}
${json(proposal)}
${entry?.proposal ? "" : `
There is no scan evidence for "${id}": find the provider's official API documentation yourself, decide which credentials it needs and which read-only resources are worth showing, and ask the user when unsure (what they want to see, which account).
`}
## Where it is used (evidence and public identifiers from scanned repos)
${usages.length ? json(usages) : "None yet — `detect` hints and `bind.repo` follow from the provider's docs (what in a repository names the project / app / service)."}

## Read first
- \`packages/connectors/vercel\` — the reference: \`package.json\`, \`tsconfig.json\`, \`src/index.ts\` (manifest, templates, bind, fetch), \`src/live.ts\` (paging inside a range), \`src/mock.ts\`, \`src/live.test.ts\`, \`src/network.test.ts\`.
- \`packages/connectors/github/src\` — \`enrich\` (per-item requests) and \`ctx.order\`.
- \`packages/core/src/connector.ts\` — the contract (\`FetchContext\`, \`FetchResult\`, \`ConnectorManifest\`); \`packages/core/src/entities.ts\` — entity schemas.

## Steps
1. **Package.** Create \`${pkg}\` (name \`@bodash/connector-${id}\`, \`private\`, \`"type": "module"\`, same scripts, dependencies and tsconfig as vercel). Source code imports **only** from \`@bodash/sdk\` (tests: \`@bodash/sdk/testing\`, \`vitest\`) — never \`@bodash/core\` or the Portal.
2. **Manifest** (\`defineConnector({ manifest, bind, fetch, enrich?, dimensionValues? })\`):
   - \`id: "${id}"\`, \`name\`, \`description\` (one line, for people and the AI), lucide \`icon\`, \`credentialsUrl\`, \`credentials\` (\`secret: true\` for tokens; least privilege, read-only scopes — say which in \`help\`). Never a repository / project id in credentials: those come from scope.
   - \`detect\`: files / dependencies / patterns from the evidence above, so future scans recognise it.
   - \`resources\`: each maps onto one existing entity kind (${ENTITY_KINDS.join(", ")}); return the entity types from \`@bodash/sdk\` (\`Deployment\`, \`PullRequest\`, …) so field names and types match \`entities.ts\` — widgets, transforms and formatters only know those fields. If a resource needs a new kind, **stop** and propose the entity schema to the user first. \`params\`: only what a widget may set; ones filled from scope say so in their label.
   - Fill \`refs\` with cross-system ids (commit SHAs, issue keys, PR numbers) — that is what joins this provider with the others.
   - \`cache.ttl\` only when the default (5m) does not fit, e.g. \`"1m"\` for live status, \`"1h"\` for slow-changing lists.
   - Native dimensions (optional): things only this provider has that users filter by (projects, environments, queues). \`manifest.dimensions\` (name, label, allLabel, description, fixed \`values\` or a \`dimensionValues[name]\` loader through \`ctx.http\`; \`dependsOn: ["repo"]\` when values depend on the picked repositories) + \`bind[name]\` mapping a value onto a resource param. Pick a dimension whose \`"*"\` means "no filter".
3. **\`bind.repo\`**: a scanned repository → resource params, usually \`perValue((v) => ({ project: v.ids.project }))\` (\`v.ids\` = the scan's identifiers for this connector, see above). Batch several repositories into one query only when the API filters by a list.
4. **\`fetch(resource, params, ctx)\`** — live from \`src/live.ts\` when \`ctx.mode === "live"\` (credentials saved), mocks otherwise:
   - **HTTP only through \`ctx.http\`** (per-connection cache with ETag, rate limit, the widget's request budget, no private addresses) — never the global \`fetch\`, never another HTTP client. \`ctx.http\` throws \`QueryBudgetError\` when the budget is used up: never swallow it (\`isQueryBudgetError\`) — at most stop paging, return what you have with \`truncated: true\`.
   - **Pages.** \`ctx.hint.pages === "all"\`: the widget aggregates or filters, so follow pagination up to \`MAX_PAGES\`; otherwise one page. Return \`{ data, truncated }\`: \`truncated: true\` whenever the provider has more than you returned (next link / cursor / page cap), so counts show "30+" instead of a wrong number.
   - **Range.** \`ctx.range\` (\`since\` / \`until\`, ISO) is on \`ctx.range.field\`, default the entity's time field (${Object.entries(TIME_FIELD).map(([k, f]) => `${k}: \`${f}\``).join(", ")}). When the API can filter by that date, pass the bounds; when results come newest-first, stop paging once past \`since\`. Bounds on another field: ignore them (BoDash filters after fetching — ignoring is never wrong, only wasteful).
   - **Order.** \`ctx.order === "asc"\`: page oldest-first if the API can sort, so a page cap drops the rows the widget needs least.
   - **Per-item requests (N+1)** — details the list endpoint lacks (checks, reviewers, …): never in \`fetch\`. Declare them in \`resource.enriched\` and fill them in \`enrich(resource, items, ctx)\`; BoDash calls it only for the rows a widget shows.
   - **Errors**: on a non-OK response throw an \`Error\` with the message \`${proposal.name} <status> on <path>: <provider message>\` — never include the token, headers or the full URL with credentials. One failing repository does not need special handling: BoDash shows the rest with a warning.
   - Mocks (\`src/mock.ts\`): realistic, built from the identifiers above, filtered by \`params\` like the live path, with \`refs\`; they are what a user sees before connecting.
5. **Templates** (\`manifest.templates\`): one or two views with existing blocks only — copy the shape of vercel's (\`createdBy: "template"\`, \`cards\` with a \`summary\` card, no scope, no repo params). Use \`source.range\` + \`transform\` for counts instead of fetching everything. Every field a widget names must exist on the entity, and the props must fit the block (\`list_catalog\`). \`pnpm --filter @bodash/portal test\` checks every template (\`checkTemplate\`) once the connector is registered.
6. **Tests** (both required):
   - \`src/network.test.ts\`: \`describeConnectorSources(import.meta.dirname)\` from \`@bodash/sdk/testing\` — fails on the global \`fetch\`, \`node:http(s)\` or an import from \`@bodash/*\` other than the SDK. Do not add an HTTP library either: the check cannot see it, but it would bypass \`ctx.http\` just the same.
   - \`src/live.test.ts\`: a fake \`ctx.http\` that answers from fixtures and records the requested paths (see vercel / supabase). Cover: mapping of one item (every required field, \`refs\`); one page vs \`pages: "all"\` up to \`MAX_PAGES\` with \`truncated\`; range bounds passed to the API and paging stopped past \`since\`; \`QueryBudgetError\` propagates or ends paging with \`truncated\`; an error response throws without the token in the message.
7. **Register**: \`apps/portal/lib/plugins.ts\`, \`transpilePackages\` in \`apps/portal/next.config.ts\`, the dependency in \`apps/portal/package.json\`, then \`pnpm install\`.
8. **Check**: \`pnpm --filter @bodash/connector-${id} test\`, \`pnpm --filter @bodash/portal test\` (templates), \`pnpm typecheck\`, \`pnpm test\`; fix until green. Then, with BoDash running, \`get_resource_data\` for each resource (mock mode) and open a template view.
9. **Tell the user**: the connector shows as "available" in BoDash (Integrations, and the repository on Repositories); they enter credentials there — never paste them to you. Name the token scopes it needs and anything you left out (resources, write actions, entity kinds you would have needed).`
  },
}
