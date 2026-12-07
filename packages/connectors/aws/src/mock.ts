import type { Deployment, Monitor, PipelineRun } from "@bodash-app/sdk"

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const REGION = "eu-west-1"
const console_ = (path: string) => `https://${REGION}.console.aws.amazon.com/${path}?region=${REGION}`

/** Names match the Vercel / Sentry sample data, so the connectors tell one story. */
type Run = [pipeline: string, id: string, status: PipelineRun["status"], sha: string, event: string, minutesAgo: number, durationSec?: number]
const RUNS: Run[] = [
  ["storefront-web-release", "7c1e9a02-4d11-4f6b-9a31-0b6f2d7e51a1", "in_progress", "e4f19ab", "Webhook", 4],
  ["storefront-api-release", "2b9d33f0-8a52-47c1-b0de-5c17a9e2f4c3", "success", "9d03c7e", "Webhook", 55, 412],
  ["storefront-web-release", "f06a41d8-13be-4e7a-8c2f-71d9e0a35b92", "failure", "31ab8f0", "Webhook", 190, 233],
  ["storefront-api-release", "a38c5e17-6f20-4b94-9d1a-e82b04c7d6f5", "success", "c77a210", "Webhook", 26 * 60, 398],
  ["storefront-web-release", "5de2b7c9-0a43-4c85-b6f1-93a7d4e08c26", "success", "0b52e6d", "StartPipelineExecution", 30 * 60, 305],
  ["admin-panel-release", "19f7a3e4-b2c6-4d08-a5e9-4c60b1d83f77", "cancelled", "7e90d41", "Webhook", 2 * 1440, 41],
  ["storefront-api-release", "c4106d8b-97e3-4a2f-8f5c-1e3b72a9d054", "failure", "a1f6b3c", "Webhook", 3 * 1440, 188],
  ["storefront-web-release", "8b72e0f5-5c19-4d63-97a4-d0e6c8b1a339", "success", "5c8e12f", "Webhook", 4 * 1440, 297],
]
export const pipelineRuns: PipelineRun[] = RUNS.map(([pipeline, id, status, sha, event, m, durationSec]) => ({
  kind: "pipeline-run",
  id,
  provider: "aws",
  name: pipeline,
  status,
  branch: "",
  commitSha: sha,
  event,
  startedAt: ago(m),
  durationSec,
  url: console_(`codesuite/codepipeline/pipelines/${pipeline}/executions/${id}/timeline`),
  refs: [sha],
}))

type Dep = [cluster: string, service: string, id: string, status: Deployment["status"], taskDef: string, minutesAgo: number, durationSec?: number, reason?: string]
const DEPS: Dep[] = [
  ["acme-prod", "storefront-web", "ecs-svc/9223370604025455196", "building", "storefront-web:84", 3],
  ["acme-prod", "storefront-web", "ecs-svc/9223370604025400112", "ready", "storefront-web:83", 29 * 60, 286],
  ["acme-prod", "storefront-api", "ecs-svc/9223370603990011842", "ready", "storefront-api:131", 55, 241],
  ["acme-prod", "storefront-api", "ecs-svc/9223370603988420590", "error", "storefront-api:130", 3 * 1440, 600, "ECS deployment circuit breaker: tasks failed to start"],
  ["acme-prod", "storefront-api", "ecs-svc/9223370603970123377", "ready", "storefront-api:129", 5 * 1440, 233],
  ["acme-staging", "storefront-web", "ecs-svc/9223370604011002301", "ready", "storefront-web:84", 40, 190],
  ["acme-staging", "admin-panel", "ecs-svc/9223370603998771204", "ready", "admin-panel:22", 9 * 60, 175],
]
export const deployments: Deployment[] = DEPS.map(([cluster, service, id, status, taskDef, m, durationSec, reason]) => ({
  kind: "deployment",
  id,
  provider: "aws",
  project: service,
  environment: cluster.endsWith("staging") ? "preview" : "production",
  status,
  commitMessage: reason,
  createdAt: ago(m),
  durationSec,
  url: console_(`ecs/v2/clusters/${cluster}/services/${service}/deployments`),
  refs: [taskDef],
}))
/** Cluster of each sample deployment, for the `cluster` / `service` params of the mock path. */
export const deploymentClusters = new Map(DEPS.map(([cluster, service, id]) => [id, { cluster, service }]))

type Alarm = [name: string, namespace: string, metric: string, state: "OK" | "ALARM" | "INSUFFICIENT_DATA", sinceMinutes: number]
const ALARMS: Alarm[] = [
  ["storefront-api-5xx-rate", "AWS/ApplicationELB", "HTTPCode_Target_5XX_Count", "ALARM", 12],
  ["storefront-web-cpu-high", "AWS/ECS", "CPUUtilization", "OK", 6 * 60],
  ["storefront-api-p99-latency", "AWS/ApplicationELB", "TargetResponseTime", "OK", 2 * 1440],
  ["orders-queue-age", "AWS/SQS", "ApproximateAgeOfOldestMessage", "OK", 9 * 1440],
  ["checkout-db-connections", "AWS/RDS", "DatabaseConnections", "INSUFFICIENT_DATA", 30],
]
export const alarms: Monitor[] = ALARMS.map(([name, namespace, metric, state, since]) => ({
  kind: "monitor",
  id: `arn:aws:cloudwatch:${REGION}:123456789012:alarm:${name}`,
  provider: "aws",
  name,
  type: "other",
  target: `${namespace}/${metric}`,
  status: state === "ALARM" ? "down" : state === "OK" ? "up" : "pending",
  service: namespace,
  statusSince: ago(since),
  lastCheckedAt: ago(Math.min(since, 5)),
  url: `https://${REGION}.console.aws.amazon.com/cloudwatch/home?region=${REGION}#alarmsV2:alarm/${encodeURIComponent(name)}`,
  refs: [],
}))
