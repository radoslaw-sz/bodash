import type { Catalog } from "../catalog"
import type { Discovery } from "../discovery"
import { ENTITY_KINDS } from "../entities"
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
    return `# Task: discovery scan of this repository for DevPortal

DevPortal is a developer dashboard configured by AI agents. It does not run AI itself — you do the scan and report a structured result.
Scan the repository in your current working directory **locally and read-only**.

## Allowed actions
- Read / Glob / Grep files (skip node_modules, vendor, dist, build, .next, .git internals).
- Read-only git: \`git remote -v\`, \`git symbolic-ref refs/remotes/origin/HEAD\` (or \`git branch --show-current\`), \`git log --format=%s -n 300\`, \`git branch -a\`, \`git ls-files\`. Use single commands (no pipes or \`&&\`); other shell commands may be denied.
- Do not modify files, do not install anything, do not call external APIs, never print or copy values of secrets (.env files: look at variable NAMES only).

## Steps
1. **Repo**: remotes, default branch. \`repo.id\` = origin URL normalized to \`host/owner/name\` (e.g. \`git@github.com:acme/shop.git\` → \`github.com/acme/shop\`); no remote → directory name.
2. **Apps**: every deployable unit (monorepo workspaces: package.json workspaces, pnpm-workspace.yaml, turbo.json, nx.json, go.work, Cargo workspaces…). Record path, framework, language. Libraries that are not deployed are not apps.
3. **Deploy targets** per app: config files, CI deploy jobs, package scripts, Dockerfiles, IaC, README.
4. **Integrations** by category — check each:
${INTEGRATION_CATEGORIES.map((c) => `   - \`${c}\`: ${CATEGORY_GUIDE[c]}`).join("\n")}
5. For each integration collect concrete \`evidence\` (path + what you found) and public \`identifiers\` that help configure it later (project ids from .vercel/project.json, org/owner, AWS region / stack names, Jira project keys, Sentry org/project slugs). Confidence: high = explicit config; medium = indirect (dependency, CI step); low = heuristic (commit message patterns).
6. **Proposals**: for every integration whose id is NOT in the list of supported connectors below, add a \`proposals\` entry describing the connector DevPortal should get: credentials the user would need (field descriptions only), resources with the entity kind they map to (existing kinds: ${ENTITY_KINDS.join(", ")}), official docs URL. Do not add proposals for supported connectors.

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

const suggestViews: PromptDefinition = {
  name: "suggest-views",
  description: "Propose and create initial dashboard views based on discovery (all scanned repos) and available blocks.",
  render: ({ catalog, discovery }) => `# Task: propose DevPortal views

Based on the discovery result and the catalog below, propose 2–4 views that would be most useful for this team.
Prefer connectors with status "connected"; connectors in "mock" mode render sample data. Use \`identifiers\` from discovery as resource \`params\` where they fit.

## Discovery (all scanned repos)
${
  discovery.connectors.length
    ? json({
        repos: discovery.repos,
        connectors: discovery.connectors.map((c) => ({
          id: c.id,
          status: c.status,
          usages: c.usages.map((u) => ({ repo: u.repoId, apps: u.appPaths, identifiers: u.identifiers })),
        })),
      })
    : "_No scan yet — run the `scan-repo` prompt first._"
}

## Connectors (id, status, resources)
${json(catalog.connectors.map((c) => ({ id: c.id, status: c.status, resources: c.resources.map((r) => ({ id: r.id, entity: r.entity, params: r.params })) })))}

## Blocks
${json(catalog.blocks.map((b) => ({ id: b.id, accepts: b.accepts, description: b.description, props: b.propsSchema })))}

## Rules
- Only connectors present in the catalog can be used; "proposed" connectors do not exist yet — mention them as a next step instead.
- A widget's block must accept the entity kind of its source resource.
- Widths are in a 12-column grid (stat cards 3, lists 6, tables 12).
- Show the proposal to the user first; create views only after they agree, using the MCP tool \`create_view\` (ViewSpec JSON schema: see \`list_catalog\`).`,
}

const createView: PromptDefinition = {
  name: "create-view",
  description: "Rules for turning a user request (e.g. 'show JIRA tasks linked to commits') into a ViewSpec.",
  render: ({ catalog, portalUrl }) => `# Task: build a DevPortal view from the user's request

1. Pick connector resources that provide the needed entities (catalog below).
2. Pick blocks that accept those entities. If no block fits, say so — do not invent block ids.
3. Build a ViewSpec and call \`create_view\` (or \`update_view\` to change an existing one).
4. Give the user the link: ${portalUrl}/views/<id>

Entities carry \`refs\` (e.g. JIRA keys in commit messages, commit SHAs on deployments); use them to relate data across connectors.

## ViewSpec JSON schema
${json(catalog.schemas.viewSpec)}

## Blocks
${json(catalog.blocks.map((b) => ({ id: b.id, accepts: b.accepts, description: b.description, props: b.propsSchema })))}

## Connector resources
${json(catalog.connectors.flatMap((c) => c.resources.map((r) => ({ connector: c.id, resource: r.id, entity: r.entity, params: r.params }))))}`,
}

const buildConnector: PromptDefinition = {
  name: "build-connector",
  description: "Scaffold a new connector package from a proposal found during discovery. Run inside the devportal repository.",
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
    return `# Task: build the "${entry.proposal.name}" connector for DevPortal

You must be in the devportal repository (it contains \`packages/connectors/\`). If not, stop and tell the user to run this from the devportal repo.

## Proposal (from discovery)
${json(entry.proposal)}

## Where it is used (evidence and public identifiers from scanned repos)
${json(entry.usages.map((u) => ({ repo: u.repoId, apps: u.appPaths, identifiers: u.identifiers, evidence: u.evidence })))}

## Steps
1. Read \`packages/connectors/vercel\` as the reference implementation (package.json, tsconfig.json, src/index.ts, src/live.ts, src/mock.ts) and \`packages/core/src/connector.ts\` / \`entities.ts\` for the contracts.
2. Create \`${pkg}\` (package name \`@devportal/connector-${id}\`) with \`defineConnector({ manifest, fetch })\`:
   - \`manifest.id = "${id}"\`, credentials from the proposal, \`credentialsUrl\`.
   - \`detect\`: files / dependencies / patterns based on the evidence above, so future scans recognise it.
   - \`resources\` mapped onto existing entity kinds (${ENTITY_KINDS.join(", ")}). If a resource needs a new kind, stop and propose the entity schema to the user first.
   - Realistic mock data in \`src/mock.ts\` (use the identifiers above for names); fill \`refs\` with cross-system ids (commit SHAs, issue keys).
   - One view template using existing blocks.
   - \`fetch\` calls the real API from \`src/live.ts\` when \`ctx.mode === "live"\` (credentials saved) and serves mocks otherwise; API docs: (${entry.proposal.docsUrl ?? "see docs"}).
3. Register it: \`apps/portal/lib/plugins.ts\`, \`transpilePackages\` in \`apps/portal/next.config.ts\`, dependency in \`apps/portal/package.json\`, then \`pnpm install\`.
4. Run \`pnpm typecheck\` and fix errors.
5. Tell the user the connector now shows as "available" in the Portal onboarding and they can enter credentials there.`
  },
}

export const PROMPTS: PromptDefinition[] = [scanRepo, suggestViews, createView, buildConnector]

export function getPrompt(name: string): PromptDefinition | undefined {
  return PROMPTS.find((p) => p.name === name)
}
