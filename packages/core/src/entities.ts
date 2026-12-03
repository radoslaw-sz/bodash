import { z } from "zod"

/**
 * Normalized entities. Every connector maps its provider's API onto these,
 * so UI blocks never depend on a specific provider.
 *
 * `refs` carries cross-system references (e.g. JIRA keys found in a commit
 * message, the commit SHA a deployment was built from). It is the foundation
 * for "connection" views (JIRA ↔ commits ↔ deployments).
 */

/**
 * Field annotations: `x-field` is the field type transforms and formatters see
 * (`fieldsOf` in fields.ts); plain strings and enums need none.
 */
const date = (description: string) => z.string().meta({ "x-field": "date", description })
const user = (description: string) => z.string().meta({ "x-field": "user", description })
const url = (description: string) => z.string().meta({ "x-field": "url", description })
const seconds = (description: string) => z.number().meta({ "x-field": "duration", description })
const text = (description: string) => z.string().describe(description)

const base = {
  id: z.string(),
  provider: z.string(),
  url: url("Link to the item at the provider").optional(),
  refs: z.array(z.string()).default([]),
  /** Set by the Portal: the connection and scope values (e.g. { repo: [id] }) this entity was fetched through. */
  origin: z.object({ connection: z.string(), tags: z.record(z.string(), z.array(z.string())) }).optional(),
}

export const CommitSchema = z.object({
  ...base,
  kind: z.literal("commit"),
  sha: text("Short commit SHA (7 chars)"),
  message: text("First line of the commit message"),
  author: user("Commit author login or name"),
  repo: text("Repository, owner/name"),
  branch: text("Branch the commit was read from").optional(),
  timestamp: date("When the commit was authored"),
})

export const PullRequestSchema = z.object({
  ...base,
  kind: z.literal("pull-request"),
  number: z.number().describe("PR number"),
  title: text("PR title"),
  author: user("PR author login"),
  state: z.enum(["open", "draft", "merged", "closed"]).describe("PR state"),
  repo: text("Repository, owner/name"),
  branch: text("Head branch"),
  checks: z.enum(["passing", "failing", "pending"]).optional().describe("Combined CI check status of the head commit (open PRs only; fetched per shown row)"),
  headSha: text("Full SHA of the head commit").optional(),
  requestedReviewers: z
    .number()
    .optional()
    .describe("Pending review requests: people / teams asked to review who have not yet (a review removes the request). 0 does not mean reviewed — nobody may have been asked."),
  createdAt: date("When the PR was opened"),
  updatedAt: date("Last activity on the PR"),
})

export const PipelineRunSchema = z.object({
  ...base,
  kind: z.literal("pipeline-run"),
  name: text("Workflow / pipeline name"),
  status: z.enum(["queued", "in_progress", "success", "failure", "cancelled"]).describe("Run status"),
  branch: text("Branch the run was triggered on"),
  commitSha: text("Commit SHA the run built"),
  event: text("Trigger event, e.g. push, pull_request").optional(),
  startedAt: date("When the run started"),
  durationSec: seconds("Run duration in seconds (finished runs only)").optional(),
})

export const DeploymentSchema = z.object({
  ...base,
  kind: z.literal("deployment"),
  project: text("Deployed project name"),
  environment: z.enum(["production", "preview", "development"]).describe("Target environment"),
  status: z.enum(["queued", "building", "ready", "error", "canceled"]).describe("Deployment status"),
  branch: text("Git branch deployed").optional(),
  commitSha: text("Git commit SHA deployed").optional(),
  commitMessage: text("Git commit message deployed").optional(),
  creator: user("Who triggered the deployment").optional(),
  createdAt: date("When the deployment was created"),
  durationSec: seconds("Build duration in seconds").optional(),
})

export const ProjectSchema = z.object({
  ...base,
  kind: z.literal("project"),
  name: text("Project name"),
  framework: text("Framework, e.g. nextjs").optional(),
  repo: text("Linked repository").optional(),
  productionUrl: url("Production URL").optional(),
  updatedAt: date("Last update"),
})

/** Reserved for the JIRA / Linear connectors. */
export const IssueSchema = z.object({
  ...base,
  kind: z.literal("issue"),
  key: text("Issue key, e.g. ABC-123"),
  title: text("Issue title"),
  status: text("Workflow status"),
  assignee: user("Assignee").optional(),
  updatedAt: date("Last update"),
})

/**
 * What actually runs, part 1: one grouped error from error tracking (a Sentry
 * issue, a Rollbar item, a Bugsnag error) — many occurrences of the same
 * error, not a single event. `refs` carry the commit SHA / release it is tied to.
 */
export const ErrorSchema = z.object({
  ...base,
  kind: z.literal("error"),
  title: text("Error type and message"),
  culprit: text("Where it happens: function, file or route").optional(),
  project: text("Project / service"),
  environment: text("Environment").optional(),
  level: z.enum(["fatal", "error", "warning", "info"]).describe("Severity"),
  status: z.enum(["unresolved", "resolved", "ignored"]).describe("Triage status"),
  events: z.number().describe("Occurrences since first seen"),
  users: z.number().optional().describe("Users affected since first seen"),
  release: text("Release it was first seen in").optional(),
  assignee: user("Assignee").optional(),
  firstSeen: date("First occurrence (range on it: new errors)"),
  lastSeen: date("Last occurrence"),
})

/**
 * What actually runs, part 2: one monitor and its current state — an uptime
 * or health check of a URL / host, a cron or heartbeat check (Better Stack,
 * UptimeRobot, Checkly, Sentry Crons, Pingdom…). A snapshot, one row per
 * monitor; outages over time are not modelled yet.
 */
export const MonitorSchema = z.object({
  ...base,
  kind: z.literal("monitor"),
  name: text("Monitor name"),
  type: z.enum(["http", "tcp", "dns", "ping", "browser", "cron", "heartbeat", "other"]).describe("Check type"),
  target: text("What is checked: URL, host:port or job").optional(),
  status: z.enum(["up", "down", "degraded", "paused", "pending"]).describe("Current state (pending = not checked yet)"),
  service: text("Service / project").optional(),
  environment: text("Environment").optional(),
  responseMs: z.number().optional().describe("Last response time, ms"),
  uptimePct: z.number().optional().describe("Uptime over the last 30 days, %"),
  statusSince: date("When the current status began").optional(),
  lastCheckedAt: date("Last run (never ran: when created)"),
})

export const EntitySchema = z.discriminatedUnion("kind", [
  CommitSchema,
  PullRequestSchema,
  PipelineRunSchema,
  DeploymentSchema,
  ProjectSchema,
  IssueSchema,
  ErrorSchema,
  MonitorSchema,
])

export type Commit = z.infer<typeof CommitSchema>
export type PullRequest = z.infer<typeof PullRequestSchema>
export type PipelineRun = z.infer<typeof PipelineRunSchema>
export type Deployment = z.infer<typeof DeploymentSchema>
export type Project = z.infer<typeof ProjectSchema>
export type Issue = z.infer<typeof IssueSchema>
export type ErrorEntity = z.infer<typeof ErrorSchema>
export type Monitor = z.infer<typeof MonitorSchema>
export type Entity = z.infer<typeof EntitySchema>
export type EntityKind = Entity["kind"]

export const ENTITY_KINDS = [
  "commit",
  "pull-request",
  "pipeline-run",
  "deployment",
  "project",
  "issue",
  "error",
  "monitor",
] as const satisfies readonly EntityKind[]
