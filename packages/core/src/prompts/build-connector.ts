import { ENTITY_KINDS } from "../entities"
import { TIME_FIELD } from "../fields"
import { ID_SEGMENT as SEGMENT } from "../registry"
import type { CatalogConnector } from "../catalog"
import type { PromptDefinition } from "./index"

/**
 * build-connector: Claude Code adds a connector — from a proposal found during
 * discovery, or for any service the user names. Two places for it, picked by
 * the id (the `Registry` naming rule):
 * - `render` → built in: a package in packages/connectors (a pull request to bodash);
 * - `acme.render` → the user's own: connectors/render.ts in their BoDash project
 *   (the folder `bodash new` made; the MCP server names it when it is elsewhere),
 *   written against @bodash-app/sdk from npm and loaded by their instance at
 *   start-up after `bodash deploy` (docs/DEPLOY.md › Extensions).
 *   A bodash checkout's extensions/acme still works (a short note says how).
 * The Portal's part is deterministic: the connector contract (`connector.ts`),
 * `ctx.http` (cache, budget, SSRF guard), the `describeConnectorSources` test
 * and `checkTemplate`.
 */

const json = (v: unknown) => "```json\n" + JSON.stringify(v, null, 2) + "\n```"
/** The public repository: reference connectors for a project that has no checkout. */
const REPO = "https://github.com/radoslaw-sz/bodash/tree/main"

/** Where the connector's files go and how it is checked and shipped — the only part that differs between the two modes. */
interface Layout {
  /** Where the agent must be; it stops otherwise. */
  where: string
  intro: string
  readFirst: string
  /** Folder of the live / mock / test modules. */
  src: string
  setup: string
  register: string
  check: string
  ship: string
}

function builtIn(id: string): Layout {
  const pkg = `packages/connectors/${id}`
  return {
    where: `You must be in a bodash checkout (it contains \`packages/connectors/\`). If not, stop: tell the user this id builds a connector into BoDash itself (a pull request, from a checkout), and that their own connector, in their BoDash project, takes their namespace: \`get_prompt('build-connector', { id: '<namespace>.${id}' })\` (BoDash shows it on the proposed integration).`,
    intro: `Mode: **built-in connector** — a package in the bodash repository, shipped to everyone (a pull request). For the user's own connector, kept out of BoDash's code, use an id with their namespace instead: \`get_prompt('build-connector', { id: '<namespace>.${id}' })\`.`,
    readFirst: `- \`packages/connectors/vercel\` — the reference: \`package.json\`, \`tsconfig.json\`, \`src/index.ts\` (manifest, templates, bind, fetch), \`src/live.ts\` (paging inside a range), \`src/mock.ts\`, \`src/live.test.ts\`, \`src/network.test.ts\`.
- \`packages/connectors/github/src\` — \`enrich\` (per-item requests) and \`ctx.order\`.
- \`packages/core/src/connector.ts\` — the contract (\`FetchContext\`, \`FetchResult\`, \`ConnectorManifest\`); \`packages/core/src/entities.ts\` — entity schemas.`,
    src: `${pkg}/src`,
    setup: `**Package.** Create \`${pkg}\` (name \`@bodash/connector-${id}\`, \`private\`, \`"type": "module"\`, same scripts, dependencies and tsconfig as vercel); the connector is \`src/index.ts\`, its modules next to it.`,
    register: `**Register**: \`apps/portal/lib/plugins.ts\`, \`transpilePackages\` in \`apps/portal/next.config.ts\`, the dependency in \`apps/portal/package.json\`, then \`pnpm install\`.`,
    check: `\`pnpm --filter @bodash/connector-${id} test\`, \`pnpm --filter @bodash/portal test\` (templates), \`pnpm typecheck\`, \`pnpm test\`; fix until green. Then, with BoDash running (\`pnpm dev:app\`), \`get_resource_data\` for each resource (mock mode) and open a template view.`,
    ship: `the connector shows as "available" in BoDash (Integrations, and the repository on Repositories) once this build runs; it reaches other instances with a release.`,
  }
}

/** The user's own connector, in their BoDash project (`bodash new <namespace>`): no BoDash code, no image build. */
function project(namespace: string, name: string): Layout {
  return {
    where: `Work in the user's **BoDash project** for the namespace \`${namespace}\`: the folder \`npx @bodash-app/cli new\` made, with \`bodash.ext.json\` saying \`"namespace": "${namespace}"\` (\`AGENTS.md\` there says the same). It is the current directory when that file is here; else the BoDash MCP server names it at the end of this prompt (it may not be the current directory — work there). If neither, ask the user where it is; with none, they make one with \`npx @bodash-app/cli new --namespace ${namespace}\`. (In a bodash checkout instead: the same files go in \`extensions/${namespace}/\` — a pnpm workspace package with \`"@bodash-app/sdk": "workspace:*"\`, run with \`BODASH_EXTENSIONS_DIR=extensions/${namespace} pnpm dev:app\`, built into an image as docs/DEPLOY.md › Extensions says — and the steps below otherwise hold.)`,
    intro: `Mode: **extension** — the user's own connector \`${namespace}.${name}\` in their BoDash project. It uses \`@bodash-app/sdk\` from npm (installed by \`bodash new\`); \`bodash deploy\` bundles it and their instance loads it at start-up — no image to build, BoDash's own code is not here and is not changed.`,
    readFirst: `- \`node_modules/@bodash-app/sdk/dist/index.d.ts\` — the contract: \`FetchContext\` (\`http\`, \`hint\`, \`range\`, \`order\`), \`FetchResult\`, \`ConnectorManifest\` and the entity types.
- The reference connector, read from the public repository: ${REPO}/packages/connectors/vercel/src (\`index.ts\` manifest, templates, bind, fetch; \`live.ts\` paging inside a range; \`mock.ts\`; \`live.test.ts\`), and \`packages/connectors/github/src\` for \`enrich\` and \`ctx.order\`.
- \`AGENTS.md\` of the project and any connector already in \`connectors/\`.`,
    src: `connectors/${name}`,
    setup: `**Files.** \`connectors/${name}.ts\`: the connector, \`export default defineConnector(...)\` — every \`.ts\` file directly in \`connectors/\` is loaded as a connector, so its other modules (\`live.ts\`, \`mock.ts\`) and tests go in \`connectors/${name}/\`. \`package.json\`, \`tsconfig.json\` and \`bodash.ext.json\` exist already. Prefer no npm dependencies: \`bodash deploy\` bundles them in and **refuses** the bundle when one reaches the network itself (\`node:http(s)\`, \`net\`, \`tls\`, \`WebSocket\`, the global \`fetch\`).
   Ids carry the namespace: the connector \`${namespace}.${name}\` (widgets' \`source.connector\` too), dimensions \`${namespace}.${name}:<name>\` in scopes, template ids \`${namespace}-…\`.`,
    register: `**Register**: nothing — \`bodash deploy\` bundles every connector in \`connectors/\`.`,
    check: `\`npm test\` and \`npm run typecheck\` (or the project's package manager); fix until green. Then \`npx bodash deploy\` in the project: it puts the connector into the user's **own instance** — the BoDash this MCP server talks to, with their scanned repositories — and prints whether the extension is active or why it was switched off (e.g. a template that does not fit); fix and run it again until active. Check it there: \`get_resource_data\` for each resource (mock data until a connection is added) and a template view. Do not send the user to \`npx bodash dev\` for this: that is a separate scratch instance (port 3100, its own empty data, no repositories) — only for someone who wants to iterate on connector code without restarting their instance.`,
    ship: `the connector runs in their instance since \`npx bodash deploy\`; a repository whose scan proposed "${name}" now reads through \`${namespace}.${name}\` — it shows as "available" (Integrations, and the repository on Repositories), with no new scan. Each change: \`npx bodash deploy\` again. Upgrades of BoDash: \`npx bodash upgrade\` checks the new image runs the project's connectors first.`,
  }
}
/** How a user's connector declares an entity kind — the rules `checkEntityDeclaration` and `checkRows` enforce. */
const declareKind = (namespace: string) => `When none fits, **declare a kind** in \`manifest.entities\` (plain data) and use it as the resource's \`entity\` (a connector of the same extension may use a kind another one declares: pass that connector as \`{ alongside: [other] }\` to \`describeConnectorData\`); start from \`suggestedEntity\` in the proposal:
     \`{ kind: "${namespace}.<name>", title, description /* what one record is */, fields: [{ name, type, description?, values?, optional? }], timeField }\`
     - Types: \`string\`; \`number\` (finite; its description names the unit — "Cost, USD", "Input tokens", "Uptime, % (0–100)"); \`duration\` (seconds); \`date\` (ISO 8601 **with a zone**, \`2026-12-09T10:00:00Z\`, or a day \`2026-12-09\` — APIs often send times without a zone (\`2026-12-09 10:00:00\`): convert them to UTC from what the docs say they are; epoch seconds / ms with \`new Date(…).toISOString()\`); \`enum\` (with \`values\`, ≤ 20); \`user\` (login or name); \`url\`. \`timeField\`: a required date field — ranges and the default order use it.
     - Flat records, one record = one thing, at most 30 fields. No lists or objects: a list to show (\`to: string[]\`) → one string joined with ", "; when one element matters → that element; how many → a \`number\` field (\`recipients\`); ids of other systems → \`refs\`.
     - Every kind has \`id\`, \`provider\`, \`url?\`, \`refs\` already — do not declare them. Records (\`CustomEntity\` from \`@bodash-app/sdk\`) carry \`kind: "${namespace}.<name>"\` and only declared fields — never \`origin\` (BoDash sets it after the fetch).`

const RECORDINGS = `A recording: \`{ params, credentials /* fake */, responses: [{ method?, url, match?: { headers?, body? }, status?, headers?, body }] }\` — \`body\` the raw response, from the provider's docs or a real call **anonymised** (emails @example.com, fake ids and names, no tokens). Requests match on method + URL (query order does not matter); \`match\` tells apart calls the URL does not (AWS \`X-Amz-Target\`, GraphQL: a subset of the JSON body); several matches are used in order (pages).`


/** The connector exists already: add to it what a view needs — never a second connector for the same service. */
function extendConnector(c: CatalogConnector, id: string, namespace: string | undefined, name: string, need: string): string {
  const layout = namespace ? project(namespace, name) : builtIn(id)
  const resources = c.resources.map((r) => ({ id: r.id, entity: r.entity, params: r.params?.map((p) => p.key) ?? [] }))
  const credentials = (c.credentials ?? []).map((f) => ({ key: f.key, secret: !!f.secret }))
  return `# Task: extend the "${c.name}" connector (\`${id}\`) with what a view needs

${layout.where}

The connector already exists: **add to it** — do not build a second connector for the same service. A second one gets no repository bindings from scans (they map the service id to this connector), makes the user enter the same token again, counts the API's cache and rate limit apart and lists the service twice.

## What is missing
${need ? need : "Not given: name it from the view the user asked for (the resource, fields or filters no current resource provides), and ask the user when unsure."}

## What it has now
${json({ resources, declaredKinds: c.entities ?? [], credentials })}

## Rules
- **Only add.** Saved widgets are recipes over these resources: never rename or remove a resource, change its \`entity\`, a param's meaning or the fields of a declared kind. Allowed: a new resource, an optional param, a new declared kind, a new template, a new \`enriched\` field.
- **Same API, same token → extend. Another product** (even with a shared login, like Jira and Confluence) **→ a new connector**: \`get_prompt('build-connector', { id: '<namespace>.<name>' })\`.
- **Credentials**: a new field must be optional — saved connections do not have it. If the new resource needs wider token scopes, tell the user which: existing connections get a 403 on it until the token is updated.
- \`detect\` and \`bind.repo\` stay as they are, unless the new resource reads another identifier; then add the \`detect\` pattern for it and tell the user it reaches only repositories scanned afterwards.
- **Entity**: prefer a built-in kind (${ENTITY_KINDS.join(", ")}). ${namespace ? declareKind(namespace) : "When none fits, ask the user, then add the kind to `packages/core/src/entities.ts` as CLAUDE.md says."}
- New resources follow the same contract as the existing ones: \`ctx.http\` only, pages inside \`ctx.range\` up to \`MAX_PAGES\` with \`truncated\`, \`ctx.order\`, N+1 in \`enrich\`, errors without the token, \`refs\`.

## Steps
1. Read the connector's files in \`${layout.src}\` and its tests first (\`index.ts\`, \`live.ts\`, \`mock.ts\`, \`recordings/\`); follow their style.
2. Add the resource to the manifest, \`fetch\` (live and mock), and — when it fits — a template.
3. Tests for each new resource: \`recordings/<resource>.json\` for \`describeConnectorData\` (${RECORDINGS}) and cases in \`live.test.ts\` (mapping, paging / \`truncated\`, range bounds, an error without the token). The existing tests stay green unchanged.
4. **Check**: ${layout.check}
5. **Tell the user**: ${layout.ship} Name the token scopes the new resource needs, and what you left out.`
}

export const buildConnector: PromptDefinition = {
  name: "build-connector",
  description:
    "Scaffold a new connector — from a proposal found during discovery, or for any service the user names — or, when the id already exists, extend that connector with what a view needs (never build a second connector for the same service). A plain id ('jira') is built into BoDash (run in the bodash repository); a namespaced one ('acme.jira') is the user's own, in their BoDash project.",
  args: [
    {
      name: "id",
      description: "Connector id — a proposed one, or any service to build for, e.g. 'jira'. With a namespace ('acme.jira') it becomes the user's own extension instead of a built-in connector.",
      required: true,
    },
    {
      name: "need",
      description: "For an existing connector: what the view needs that it lacks (e.g. 'sprints with start and end dates'). The prompt then extends the connector instead of building a new one.",
    },
  ],
  render: ({ discovery, catalog, args }) => {
    const id = args.id?.trim() ?? ""
    if (!id) return `Pass the id of the service to build a connector for, e.g. get_prompt('build-connector', { id: 'jira' }) — or { id: 'acme.jira' } for your own extension under the namespace "acme".`
    const [namespace, name] = id.includes(".") ? [id.slice(0, id.indexOf(".")), id.slice(id.indexOf(".") + 1)] : [undefined, id]
    if (!SEGMENT.test(name) || (namespace !== undefined && !SEGMENT.test(namespace)))
      return `"${id}" is not a connector id: lowercase letters, digits and dashes — "jira", or "<namespace>.<name>" ("acme.jira") for your own extension.`
    const existing = catalog.connectors.find((c) => c.id === id)
    if (existing) return extendConnector(existing, id, namespace, name, args.need?.trim() ?? "")
    if (namespace && catalog.connectors.some((c) => c.id === name))
      return `BoDash already has a built-in "${name}" connector. Build "${id}" only for what it does not cover — say so to the user first; otherwise use "${name}".`
    const layout = namespace ? project(namespace, name) : builtIn(id)
    const own = namespace ? catalog.connectors.filter((c) => c.id.startsWith(`${namespace}.`)) : []
    // Discovery proposes services by their plain name: a namespaced build still uses its evidence.
    const entry = discovery.connectors.find((c) => c.id === id) ?? discovery.connectors.find((c) => c.id === name && !!c.proposal)
    // No proposal from a scan: the user asked for this service directly — the agent works out the proposal itself.
    const proposal = entry?.proposal ?? { id: name, name, description: `Requested by the user (no repository scan found it).`, docsUrl: undefined }
    const usages = (entry?.usages ?? []).map((u) => ({ repo: u.repoId, apps: u.appPaths, identifiers: u.identifiers, evidence: u.evidence }))
    return `# Task: build the "${proposal.name}" connector for BoDash

${layout.where}

${layout.intro}
${own.length ? `
The user already has own connectors in this namespace: ${own.map((c) => `\`${c.id}\` (${c.name})`).join(", ")}. If one of them already reads this service, **do not build another**: extend it with \`get_prompt('build-connector', { id: '<its id>', need: '<what is missing>' })\`. Build a new one only for a different service.
` : ""}
A connector maps a provider's API onto BoDash's entities. It only **reads**; it never stores data and never sees a secret except through \`ctx.credentials\`. Widgets store a recipe (resource + params + range + transform); BoDash fetches through the connector, filters by the range, transforms and caches. The connector's job: the right requests, complete pages, correct fields.

## Proposal ${entry?.proposal ? "(from discovery)" : "(requested directly — not found in a scan)"}
${json(proposal)}
${entry?.proposal ? "" : `
There is no scan evidence for "${id}": find the provider's official API documentation yourself, decide which credentials it needs and which read-only resources are worth showing, and ask the user when unsure (what they want to see, which account).
`}
## Where it is used (evidence and public identifiers from scanned repos)
${usages.length ? json(usages) : "None yet — `detect` hints and `bind.repo` follow from the provider's docs (what in a repository names the project / app / service)."}

## Read first
${layout.readFirst}

## Steps
1. ${layout.setup}
   Source code imports **only** from \`@bodash-app/sdk\` (tests: \`@bodash-app/sdk/testing\`, \`vitest\`) — never \`@bodash/core\` or the Portal.
2. **Manifest** (\`defineConnector({ manifest, bind, fetch, enrich?, dimensionValues? })\`):
   - \`id: "${id}"\`, \`name\`, \`description\` (one line, for people and the AI), lucide \`icon\`, \`credentialsUrl\`, \`credentials\` (\`secret: true\` for tokens; least privilege, read-only scopes — say which in \`help\`; \`kind: "url"\` on a field that says where requests go, such as a host or base URL, so changing it requires the secrets again). Never a repository / project id in credentials: those come from scope.
   - \`detect\`: files / dependencies / patterns from the evidence above, so future scans recognise it — and one pattern per identifier \`bind.repo\` reads, naming its key, like the built-in connectors: \`"the project name from … — report it as identifiers.project (BoDash binds a repository by it)"\`. The next repositories are scanned with these hints: a key they report differently leaves that repository unbound.
   - \`resources\`: each maps onto one entity kind (\`entity\`). Prefer a built-in one (${ENTITY_KINDS.join(", ")}) when its fields tell the truth about the data; return its type from \`@bodash-app/sdk\` (\`Deployment\`, \`PullRequest\`, …) — widgets, transforms and formatters only know a kind's fields. ${namespace ? declareKind(namespace) : "When none fits, ask the user, then add the kind to `packages/core/src/entities.ts` as CLAUDE.md says (schema with `x-field`, `fields.ts` `SCHEMAS` / `TIME_FIELD`, SDK type export, tones in `ui-blocks` `format.tsx`)."} \`params\`: only what a widget may set; ones filled from scope say so in their label.
   - Fill \`refs\` with cross-system ids (commit SHAs, issue keys, PR numbers) — that is what joins this provider with the others.
   - \`cache.ttl\` only when the default (5m) does not fit, e.g. \`"1m"\` for live status, \`"1h"\` for slow-changing lists.
   - Native dimensions (optional): things only this provider has that users filter by (projects, environments, queues). \`manifest.dimensions\` (name, label, allLabel, description, fixed \`values\` or a \`dimensionValues[name]\` loader through \`ctx.http\`; \`dependsOn: ["repo"]\` when values depend on the picked repositories) + \`bind[name]\` mapping a value onto a resource param. Pick a dimension whose \`"*"\` means "no filter".
3. **\`bind.repo\`**: a scanned repository → resource params (the identifier keys above, across every repository listed — read each one the repositories actually use), usually \`perValue((v) => ({ project: v.ids.project }))\` (\`v.ids\` = the scan's identifiers for this connector, see above). Batch several repositories into one query only when the API filters by a list.
4. **\`fetch(resource, params, ctx)\`** — live from \`${layout.src}/live.ts\` when \`ctx.mode === "live"\` (credentials saved), mocks otherwise:
   - **HTTP only through \`ctx.http\`** (per-connection cache with ETag, rate limit, the widget's request budget, no private addresses) — never the global \`fetch\`, never another HTTP client. \`ctx.http\` throws \`QueryBudgetError\` when the budget is used up: never swallow it (\`isQueryBudgetError\`) — at most stop paging, return what you have with \`truncated: true\`.
   - **Pages.** \`ctx.hint.pages === "all"\`: the widget aggregates or filters, so follow pagination up to \`MAX_PAGES\`; otherwise one page. Return \`{ data, truncated }\`: \`truncated: true\` whenever the provider has more than you returned (next link / cursor / page cap), so counts show "30+" instead of a wrong number.
   - **Range.** \`ctx.range\` (\`since\` / \`until\`, ISO) is on \`ctx.range.field\`, default the entity's time field (${Object.entries(TIME_FIELD).map(([k, f]) => `${k}: \`${f}\``).join(", ")}; a declared kind: its \`timeField\`). When the API can filter by that date, pass the bounds; when results come newest-first, stop paging once past \`since\`. Bounds on another field: ignore them (BoDash filters after fetching — ignoring is never wrong, only wasteful).
   - **Order.** \`ctx.order === "asc"\`: page oldest-first if the API can sort, so a page cap drops the rows the widget needs least.
   - **Per-item requests (N+1)** — details the list endpoint lacks (checks, reviewers, …): never in \`fetch\`. Declare them in \`resource.enriched\` and fill them in \`enrich(resource, items, ctx)\`; BoDash calls it only for the rows a widget shows.
   - **Errors**: on a non-OK response throw an \`Error\` with the message \`${proposal.name} <status> on <path>: <provider message>\` — never include the token, headers or the full URL with credentials. One failing repository does not need special handling: BoDash shows the rest with a warning.
   - Mocks (\`${layout.src}/mock.ts\`): realistic, built from the identifiers above, filtered by \`params\` like the live path, with \`refs\`; they are what a user sees before connecting, and pass the same strict check as live data (step 6).
5. **Templates** (\`manifest.templates\`): one or two views with existing blocks only — copy the shape of vercel's (\`createdBy: "template"\`, \`cards\` with a \`summary\` card, no scope, no repo params). Use \`source.range\` + \`transform\` for counts instead of fetching everything. Every field a widget names must exist on the entity, and the props must fit the block (\`list_catalog\`). The Portal's tests check every template (\`checkTemplate\`, step 8).
6. **Tests** (both required):
   - \`${layout.src}/network.test.ts\`: \`describeConnectorSources(import.meta.dirname)\`${namespace ? ` and \`describeConnectorSources(path.dirname(import.meta.dirname))\` (the entry file \`connectors/${name}.ts\`)` : ""} from \`@bodash-app/sdk/testing\` — fails on the global \`fetch\`, \`node:http(s)\` or an import from \`@bodash/*\` other than the SDK. Do not add an HTTP library either: the check cannot see it, but it would bypass \`ctx.http\` just the same.
   - \`${layout.src}/data.test.ts\`: \`describeConnectorData(connector, import.meta.dirname)\` from \`@bodash-app/sdk/testing\` — runs each resource's **live** \`fetch\` against recorded raw API responses (\`${layout.src}/recordings/<resource>.json\`, one per resource) and checks the records **strictly** against the entity kind, mocks too. ${RECORDINGS}${namespace ? " `bodash deploy` runs the same check and refuses a bundle that fails it." : ""}
   - \`${layout.src}/live.test.ts\`: a fake \`ctx.http\` that answers from fixtures and records the requested paths (see vercel / supabase). Cover: mapping of one item (every required field, \`refs\`); one page vs \`pages: "all"\` up to \`MAX_PAGES\` with \`truncated\`; range bounds passed to the API and paging stopped past \`since\`; \`QueryBudgetError\` propagates or ends paging with \`truncated\`; an error response throws without the token in the message.
7. ${layout.register}
8. **Check**: ${layout.check} Once the user has added a connection, read each resource live with \`get_resource_data\`: warnings of kind \`invalid-data\` say where the real API and your mapping differ — fix the mapping and add the case to the recordings.
9. **Tell the user**: ${layout.ship} They enter credentials in BoDash — never paste them to you. Name the token scopes it needs and anything you left out (resources, write actions, entity kinds you would have needed).`
  },
}
