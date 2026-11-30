import { z } from "zod"

/**
 * Normalized entities. Every connector maps its provider's API onto these,
 * so UI blocks never depend on a specific provider.
 *
 * `refs` carries cross-system references (e.g. JIRA keys found in a commit
 * message, the commit SHA a deployment was built from). It is the foundation
 * for "connection" views (JIRA ↔ commits ↔ deployments).
 */

const base = {
  id: z.string(),
  provider: z.string(),
  url: z.string().optional(),
  refs: z.array(z.string()).default([]),
  /** Set by the Portal: the connection and scope values (e.g. { repo: [id] }) this entity was fetched through. */
  origin: z.object({ connection: z.string(), tags: z.record(z.string(), z.array(z.string())) }).optional(),
}

export const CommitSchema = z.object({
  ...base,
  kind: z.literal("commit"),
  sha: z.string(),
  message: z.string(),
  author: z.string(),
  repo: z.string(),
  branch: z.string().optional(),
  timestamp: z.string(),
})

export const PullRequestSchema = z.object({
  ...base,
  kind: z.literal("pull-request"),
  number: z.number(),
  title: z.string(),
  author: z.string(),
  state: z.enum(["open", "draft", "merged", "closed"]),
  repo: z.string(),
  branch: z.string(),
  checks: z.enum(["passing", "failing", "pending"]).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const PipelineRunSchema = z.object({
  ...base,
  kind: z.literal("pipeline-run"),
  name: z.string(),
  status: z.enum(["queued", "in_progress", "success", "failure", "cancelled"]),
  branch: z.string(),
  commitSha: z.string(),
  event: z.string().optional(),
  startedAt: z.string(),
  durationSec: z.number().optional(),
})

export const DeploymentSchema = z.object({
  ...base,
  kind: z.literal("deployment"),
  project: z.string(),
  environment: z.enum(["production", "preview", "development"]),
  status: z.enum(["queued", "building", "ready", "error", "canceled"]),
  branch: z.string().optional(),
  commitSha: z.string().optional(),
  commitMessage: z.string().optional(),
  creator: z.string().optional(),
  createdAt: z.string(),
  durationSec: z.number().optional(),
})

export const ProjectSchema = z.object({
  ...base,
  kind: z.literal("project"),
  name: z.string(),
  framework: z.string().optional(),
  repo: z.string().optional(),
  productionUrl: z.string().optional(),
  updatedAt: z.string(),
})

/** Reserved for the JIRA / Linear connectors. */
export const IssueSchema = z.object({
  ...base,
  kind: z.literal("issue"),
  key: z.string(),
  title: z.string(),
  status: z.string(),
  assignee: z.string().optional(),
  updatedAt: z.string(),
})

export const EntitySchema = z.discriminatedUnion("kind", [
  CommitSchema,
  PullRequestSchema,
  PipelineRunSchema,
  DeploymentSchema,
  ProjectSchema,
  IssueSchema,
])

export type Commit = z.infer<typeof CommitSchema>
export type PullRequest = z.infer<typeof PullRequestSchema>
export type PipelineRun = z.infer<typeof PipelineRunSchema>
export type Deployment = z.infer<typeof DeploymentSchema>
export type Project = z.infer<typeof ProjectSchema>
export type Issue = z.infer<typeof IssueSchema>
export type Entity = z.infer<typeof EntitySchema>
export type EntityKind = Entity["kind"]

export const ENTITY_KINDS = [
  "commit",
  "pull-request",
  "pipeline-run",
  "deployment",
  "project",
  "issue",
] as const satisfies readonly EntityKind[]
