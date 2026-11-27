import { z } from "zod"

/**
 * Result of a repository scan. The Portal never scans by itself: it serves
 * the `scan-repo` prompt, Claude Code performs the scan locally and submits
 * a ScanResult back through MCP.
 */

export const DetectedIntegrationSchema = z.object({
  connector: z
    .string()
    .describe("Connector id (may be one the Portal does not support yet, e.g. 'aws')"),
  confidence: z.enum(["high", "medium", "low"]),
  evidence: z.array(z.string()).describe("Files / config lines that justify the detection"),
  details: z.record(z.string(), z.string()).optional(),
})

export const DetectedAppSchema = z.object({
  name: z.string(),
  path: z.string(),
  framework: z.string().optional(),
  deployTarget: z.string().optional().describe("Connector id of the deploy platform"),
})

export const ScanResultSchema = z.object({
  repo: z.object({
    name: z.string(),
    root: z.string().optional(),
    remotes: z.array(z.object({ name: z.string(), url: z.string() })).default([]),
    defaultBranch: z.string().optional(),
  }),
  apps: z.array(DetectedAppSchema).default([]),
  integrations: z.array(DetectedIntegrationSchema).default([]),
  notes: z.array(z.string()).default([]),
  scannedAt: z.string().optional(),
})

export type DetectedIntegration = z.infer<typeof DetectedIntegrationSchema>
export type DetectedApp = z.infer<typeof DetectedAppSchema>
export type ScanResult = z.infer<typeof ScanResultSchema>

/** Example used by the onboarding "demo" button and docs. */
export const DEMO_SCAN_RESULT: ScanResult = {
  repo: {
    name: "acme/storefront",
    remotes: [{ name: "origin", url: "git@github.com:acme/storefront.git" }],
    defaultBranch: "main",
  },
  apps: [
    { name: "web", path: "apps/web", framework: "nextjs", deployTarget: "vercel" },
    { name: "api", path: "services/api", framework: "node", deployTarget: "aws" },
  ],
  integrations: [
    {
      connector: "github",
      confidence: "high",
      evidence: ["remote origin → github.com/acme/storefront", ".github/workflows/ci.yml"],
    },
    {
      connector: "vercel",
      confidence: "high",
      evidence: ["apps/web/vercel.json", "apps/web/.vercel/project.json"],
    },
    {
      connector: "aws",
      confidence: "medium",
      evidence: ["services/api/serverless.yml", "infra/cdk.json"],
    },
    {
      connector: "jira",
      confidence: "low",
      evidence: ["commit messages reference keys like SHOP-123"],
    },
  ],
  notes: ["Monorepo (pnpm workspaces)"],
  scannedAt: new Date(0).toISOString(),
}
