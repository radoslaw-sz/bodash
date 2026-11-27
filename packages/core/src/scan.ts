import { z } from "zod"
import { ENTITY_KINDS } from "./entities"

/**
 * Result of a repository scan (discovery). The Portal never scans by itself:
 * it serves the `scan-repo` prompt, an AI agent (Claude Code, Cursor, the
 * `devportal scan` CLI) performs the scan locally and submits a ScanResult.
 *
 * Every field carries `.describe()` — those descriptions end up in the JSON
 * Schema the agent reads, so they are part of the instructions.
 */

export const SCAN_SCHEMA_VERSION = 2

export const INTEGRATION_CATEGORIES = [
  "vcs",
  "ci",
  "deploy",
  "cloud",
  "issues",
  "monitoring",
  "analytics",
  "feature-flags",
  "database",
  "other",
] as const

export const IntegrationCategorySchema = z.enum(INTEGRATION_CATEGORIES)

const connectorId = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, "use a short lowercase id, e.g. 'aws', 'sentry', 'github-actions'")

export const EvidenceSchema = z.object({
  path: z.string().describe("Repo-relative file path, or 'git log' / 'git remote' for git-derived evidence"),
  detail: z.string().optional().describe("What exactly was found (config key, dependency, pattern). Never a secret value."),
})

export const DetectedIntegrationSchema = z.object({
  connector: connectorId.describe(
    "Connector id. Use the catalog id when the Portal supports it; otherwise a short lowercase id such as 'aws', 'sentry', 'jira'.",
  ),
  category: IntegrationCategorySchema,
  confidence: z.enum(["high", "medium", "low"]),
  evidence: z.array(EvidenceSchema).min(1).describe("Concrete files / config entries that justify the detection"),
  appPaths: z.array(z.string()).optional().describe("Paths of the apps that use this integration (from `apps`)"),
  identifiers: z
    .record(z.string(), z.string())
    .optional()
    .describe(
      "Public, non-secret identifiers useful for configuring the connector: project ids, org/team slugs, region, JIRA project keys… NEVER tokens, passwords or keys.",
    ),
})

export const DetectedAppSchema = z.object({
  name: z.string(),
  path: z.string().describe("Repo-relative path ('.' for a single-app repo)"),
  framework: z.string().optional().describe("e.g. nextjs, remix, express, nestjs, django, spring"),
  language: z.string().optional().describe("e.g. typescript, python, go"),
  deployTargets: z.array(z.string()).default([]).describe("Connector ids of the platforms this app is deployed to"),
})

export const ProposedResourceSchema = z.object({
  id: z.string().describe("Resource id, e.g. 'issues', 'functions', 'errors'"),
  title: z.string(),
  description: z.string(),
  entity: z
    .string()
    .describe(`Entity kind this resource maps to. Prefer an existing one: ${ENTITY_KINDS.join(", ")}. Otherwise propose a new kind name.`),
  suggestedEntity: z
    .string()
    .optional()
    .describe("Only when `entity` is not an existing kind: short description of the fields the new entity needs"),
  apiHint: z.string().optional().describe("API endpoint / SDK call that provides the data"),
})

export const ProposedCredentialSchema = z.object({
  key: z.string(),
  label: z.string(),
  secret: z.boolean().optional(),
  required: z.boolean().optional(),
  help: z.string().optional(),
  placeholder: z.string().optional().describe("Format hint only (e.g. 'ATATT…'), never a real value"),
})

export const ConnectorProposalSchema = z.object({
  id: connectorId.describe("Same id as used in `integrations[].connector`"),
  name: z.string(),
  category: IntegrationCategorySchema,
  description: z.string().describe("What the connector would show in DevPortal and why it is useful for this repo"),
  docsUrl: z.string().optional().describe("Official API docs URL"),
  credentialsUrl: z.string().optional().describe("Where the user creates a token"),
  credentials: z.array(ProposedCredentialSchema).describe("Fields the user would fill in the Portal form (descriptions only)"),
  resources: z.array(ProposedResourceSchema).min(1),
})

export const ScanResultSchema = z.object({
  schemaVersion: z.literal(SCAN_SCHEMA_VERSION).default(SCAN_SCHEMA_VERSION),
  repo: z.object({
    id: z
      .string()
      .min(1)
      .describe(
        "Stable repo id: normalized origin remote without protocol/user/.git, e.g. 'github.com/acme/storefront'. Without a remote: the directory name.",
      ),
    name: z.string().describe("Human-readable name, e.g. 'acme/storefront'"),
    remotes: z.array(z.object({ name: z.string(), url: z.string() })).default([]),
    defaultBranch: z.string().optional(),
    headSha: z.string().optional().describe("Output of `git rev-parse HEAD` — lets the Portal flag the scan as stale once the repo moves on"),
  }),
  apps: z.array(DetectedAppSchema).default([]),
  integrations: z.array(DetectedIntegrationSchema).default([]),
  proposals: z
    .array(ConnectorProposalSchema)
    .default([])
    .describe("One proposal per detected integration that has NO connector in the Portal catalog yet"),
  notes: z.array(z.string()).default([]).describe("Anything else worth knowing (monorepo tool, unusual setup, uncertainties)"),
  scannedAt: z.string().optional().describe("Leave empty — set by the Portal"),
})

export type IntegrationCategory = z.infer<typeof IntegrationCategorySchema>
export type Evidence = z.infer<typeof EvidenceSchema>
export type DetectedIntegration = z.infer<typeof DetectedIntegrationSchema>
export type DetectedApp = z.infer<typeof DetectedAppSchema>
export type ConnectorProposal = z.infer<typeof ConnectorProposalSchema>
export type ScanResult = z.infer<typeof ScanResultSchema>
export type ScanResultInput = z.input<typeof ScanResultSchema>

// ---- deterministic checks (no AI) ------------------------------------------

const SECRET_PATTERNS: [RegExp, string][] = [
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/, "GitHub token"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/, "GitHub token"],
  [/\b(AKIA|ASIA)[A-Z0-9]{16}\b/, "AWS access key"],
  [/\bsk_(live|test)_[A-Za-z0-9]{10,}/, "Stripe key"],
  [/\bsk-[A-Za-z0-9_-]{20,}/, "API key"],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/, "Slack token"],
  [/\bAIza[0-9A-Za-z_-]{30,}/, "Google API key"],
  [/\bATATT[A-Za-z0-9_=-]{20,}/, "Atlassian token"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./, "JWT"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key"],
  [/:\/\/[^/\s:@]+:[^/\s@]+@/, "credentials in URL"],
]

function entropy(s: string): number {
  const freq = new Map<string, number>()
  for (const ch of s) freq.set(ch, (freq.get(ch) ?? 0) + 1)
  let h = 0
  for (const n of freq.values()) h -= (n / s.length) * Math.log2(n / s.length)
  return h
}

/** Returns a reason when a string looks like a secret. */
export function looksLikeSecret(value: string): string | undefined {
  for (const [re, label] of SECRET_PATTERNS) if (re.test(value)) return label
  // Long random-looking tokens (ids like UUIDs / prj_… are short or low-entropy enough to pass).
  for (const token of value.split(/[\s"'=:,]+/)) {
    if (token.length >= 32 && /^[A-Za-z0-9+/_-]+=*$/.test(token) && entropy(token) > 4.5) return "high-entropy token"
  }
  return undefined
}

/**
 * Checks beyond the zod schema: secrets leaking into the result, proposals
 * for connectors that already exist, proposals/integrations mismatch.
 * Errors are phrased so an agent can fix them and resubmit.
 */
export function checkScan(scan: ScanResult, knownConnectorIds: Iterable<string>): { errors: string[]; warnings: string[] } {
  const known = new Set(knownConnectorIds)
  const errors: string[] = []
  const warnings: string[] = []

  const checkValue = (where: string, value: string) => {
    const reason = looksLikeSecret(value)
    if (reason) errors.push(`${where}: looks like a secret (${reason}). Remove it — secrets are entered by the user in the Portal, never sent by the agent.`)
  }
  scan.repo.remotes.forEach((r, i) => checkValue(`repo.remotes.${i}.url`, r.url))
  scan.integrations.forEach((integ, i) => {
    integ.evidence.forEach((e, j) => checkValue(`integrations.${i}.evidence.${j}`, `${e.path} ${e.detail ?? ""}`))
    for (const [k, v] of Object.entries(integ.identifiers ?? {})) checkValue(`integrations.${i}.identifiers.${k}`, v)
  })
  scan.proposals.forEach((p, i) => p.credentials.forEach((c, j) => c.placeholder && checkValue(`proposals.${i}.credentials.${j}.placeholder`, c.placeholder)))
  scan.notes.forEach((n, i) => checkValue(`notes.${i}`, n))

  const detected = new Set(scan.integrations.map((i) => i.connector))
  const seen = new Set<string>()
  scan.integrations.forEach((integ, i) => {
    if (seen.has(integ.connector)) errors.push(`integrations.${i}: "${integ.connector}" is listed twice — merge the evidence into one entry.`)
    seen.add(integ.connector)
  })
  scan.proposals.forEach((p, i) => {
    if (known.has(p.id)) errors.push(`proposals.${i}: connector "${p.id}" already exists in the Portal — remove the proposal and keep only the integration.`)
    if (!detected.has(p.id)) warnings.push(`proposals.${i}: "${p.id}" has no matching entry in integrations.`)
  })
  const proposed = new Set(scan.proposals.map((p) => p.id))
  for (const integ of scan.integrations) {
    if (!known.has(integ.connector) && !proposed.has(integ.connector))
      warnings.push(`integration "${integ.connector}" has no connector in the Portal and no proposal — consider adding one to proposals.`)
  }
  return { errors, warnings }
}

/** Filesystem-safe key for a repo id. */
export function repoSlug(repoId: string): string {
  return repoId.toLowerCase().replace(/[^a-z0-9._-]+/g, "__").replace(/^[._]+/, "").slice(0, 120) || "repo"
}

// ---- demo ------------------------------------------------------------------

/** Example used by the onboarding "demo" button and docs. */
export const DEMO_SCAN_RESULT: ScanResultInput = {
  schemaVersion: SCAN_SCHEMA_VERSION,
  repo: {
    id: "github.com/acme/storefront",
    name: "acme/storefront",
    remotes: [{ name: "origin", url: "git@github.com:acme/storefront.git" }],
    defaultBranch: "main",
    headSha: "4f1c2e9b7a0d3c5e8f6a1b2c3d4e5f6a7b8c9d0e",
  },
  apps: [
    { name: "web", path: "apps/web", framework: "nextjs", language: "typescript", deployTargets: ["vercel"] },
    { name: "api", path: "services/api", framework: "express", language: "typescript", deployTargets: ["aws"] },
  ],
  integrations: [
    {
      connector: "github",
      category: "vcs",
      confidence: "high",
      evidence: [
        { path: "git remote", detail: "origin → github.com/acme/storefront" },
        { path: ".github/workflows/ci.yml", detail: "GitHub Actions CI" },
      ],
      identifiers: { owner: "acme", repo: "storefront" },
    },
    {
      connector: "vercel",
      category: "deploy",
      confidence: "high",
      evidence: [{ path: "apps/web/vercel.json" }, { path: "apps/web/.vercel/project.json", detail: "projectId, orgId" }],
      appPaths: ["apps/web"],
      identifiers: { project: "storefront-web" },
    },
    {
      connector: "aws",
      category: "cloud",
      confidence: "medium",
      evidence: [
        { path: "services/api/serverless.yml", detail: "provider: aws, runtime nodejs20.x, region eu-central-1" },
        { path: "infra/cdk.json" },
      ],
      appPaths: ["services/api"],
      identifiers: { region: "eu-central-1", service: "storefront-api" },
    },
    {
      connector: "jira",
      category: "issues",
      confidence: "low",
      evidence: [{ path: "git log", detail: "142 of 300 commit subjects reference keys like SHOP-123" }],
      identifiers: { projectKeys: "SHOP" },
    },
  ],
  proposals: [
    {
      id: "aws",
      name: "AWS",
      category: "cloud",
      description: "Lambda functions and CloudFormation stacks of the serverless API, with deploy status per stage.",
      docsUrl: "https://docs.aws.amazon.com/lambda/latest/api/welcome.html",
      credentialsUrl: "https://console.aws.amazon.com/iam/home#/security_credentials",
      credentials: [
        { key: "accessKeyId", label: "Access key ID", secret: true, required: true },
        { key: "secretAccessKey", label: "Secret access key", secret: true, required: true },
        { key: "region", label: "Region", required: true, placeholder: "eu-central-1" },
      ],
      resources: [
        { id: "stacks", title: "Stacks", description: "CloudFormation stacks with last update status", entity: "deployment", apiHint: "cloudformation:DescribeStacks" },
        { id: "functions", title: "Lambda functions", description: "Functions with runtime and last modified", entity: "project", apiHint: "lambda:ListFunctions" },
      ],
    },
    {
      id: "jira",
      name: "Jira",
      category: "issues",
      description: "Issues referenced in commits (SHOP-*) — links tasks with commits and deployments via refs.",
      docsUrl: "https://developer.atlassian.com/cloud/jira/platform/rest/v3/",
      credentialsUrl: "https://id.atlassian.com/manage-profile/security/api-tokens",
      credentials: [
        { key: "site", label: "Site URL", required: true, placeholder: "https://acme.atlassian.net" },
        { key: "email", label: "Account email", required: true },
        { key: "token", label: "API token", secret: true, required: true },
      ],
      resources: [
        { id: "issues", title: "Issues", description: "Issues by JQL / project key", entity: "issue", apiHint: "GET /rest/api/3/search?jql=project=SHOP" },
      ],
    },
  ],
  notes: ["Monorepo (pnpm workspaces)"],
}
