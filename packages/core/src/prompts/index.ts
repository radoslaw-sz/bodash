import type { Catalog } from "../catalog"
import type { ScanResult } from "../scan"

/**
 * Prompts served to AI agents. This is where the Portal's "intelligence"
 * lives: the Portal never calls a model, it hands agents precise
 * instructions and validates what they send back.
 */

export interface PromptContext {
  catalog: Catalog
  scan?: ScanResult | null
  portalUrl: string
}

export interface PromptDefinition {
  name: string
  description: string
  render(ctx: PromptContext): string
}

const json = (v: unknown) => "```json\n" + JSON.stringify(v, null, 2) + "\n```"

const scanRepo: PromptDefinition = {
  name: "scan-repo",
  description: "Scan the current repository and report apps, deploy targets and integrations.",
  render: ({ catalog }) => {
    const hints = catalog.connectors.map((c) => ({ connector: c.id, name: c.name, detect: c.detect }))
    return `# Task: scan this repository for DevPortal

You are connected to DevPortal (a dashboard that is configured by AI agents).
Scan the repository in your current working directory **locally** (read files, run read-only git commands). Do not modify anything.

## Find out
1. Repository: name, git remotes, default branch.
2. Applications: every deployable app (monorepo packages included) with its path and framework.
3. Where each app is deployed (Vercel, AWS, Netlify, Fly, Kubernetes, Docker registry…) — look at config files, CI workflows, IaC, package scripts, README.
4. External systems the team uses: CI (GitHub Actions…), issue trackers (JIRA keys in commits/branches like ABC-123, Linear), monitoring (Sentry, Datadog), cloud (AWS, GCP).

## Detection hints for connectors the Portal supports
Report other integrations too, even if no connector exists yet (use a short lowercase id such as "aws", "sentry", "jira").
${json(hints)}

## Output
Call the MCP tool \`submit_scan_result\` with an object matching this JSON schema. Every integration needs concrete \`evidence\` (file paths, config keys). Never include secrets or token values.
${json(catalog.schemas.scanResult)}

Afterwards tell the user which integrations were found and that they can enter credentials in the Portal (tool \`request_credentials\`).`
  },
}

const suggestViews: PromptDefinition = {
  name: "suggest-views",
  description: "Propose and create initial dashboard views based on the scan result and available blocks.",
  render: ({ catalog, scan }) => `# Task: propose DevPortal views

Based on the scan result and the catalog below, propose 2–4 views that would be most useful for this team.
Prefer connectors with status "connected"; connectors in "mock" mode render sample data.

## Scan result
${scan ? json(scan) : "_No scan yet — run the `scan-repo` prompt first._"}

## Connectors (id, status, resources)
${json(catalog.connectors.map((c) => ({ id: c.id, status: c.status, resources: c.resources.map((r) => ({ id: r.id, entity: r.entity, params: r.params })) })))}

## Blocks
${json(catalog.blocks.map((b) => ({ id: b.id, accepts: b.accepts, description: b.description, props: b.propsSchema })))}

## Rules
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

export const PROMPTS: PromptDefinition[] = [scanRepo, suggestViews, createView]

export function getPrompt(name: string): PromptDefinition | undefined {
  return PROMPTS.find((p) => p.name === name)
}
