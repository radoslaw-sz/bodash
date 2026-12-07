import { defineConnector, perValue, type Entity, type ViewSpecInput } from "@bodash-app/sdk"
import { fetchAlarms, fetchDeployments, fetchPipelineRuns, type AwsCtx } from "./live"
import { alarms, deploymentClusters, deployments, pipelineRuns } from "./mock"

// ---- template building blocks ---------------------------------------------------

type Source = NonNullable<ViewSpecInput["widgets"][number]["source"]>
/** A table in a dashboard card keeps a few columns, so it fits the card without scrolling sideways. */
const cardColumns = <C extends { field: string }>(columns: C[], fields: string[]) => columns.filter((c) => fields.includes(c.field))

const aws = (resource: string, extra: Partial<Source> = {}): Source => ({ connector: "aws", resource, ...extra })
const isIn = (field: string, value: string[]) => ({ field, op: "in" as const, value })
const count = (as: string, field: string, value: string[]) => ({ op: "count" as const, as, where: [isIn(field, value)] })
const runItem = { title: { field: "name" }, status: "status", subtitle: [{ field: "commitSha", format: "code" }, "event"], aside: ["startedAt", "durationSec"] }
const deploymentColumns = [
  { field: "status" },
  { field: "project", format: "link" },
  { field: "environment", format: "text" },
  { field: "durationSec", label: "Rollout" },
  { field: "createdAt", label: "Started" },
]
const alarmColumns = [{ field: "status" }, { field: "name", format: "link" }, { field: "target", label: "Metric" }, { field: "statusSince", label: "Since" }]

const REGIONS = "us-east-1, eu-west-1, …"

export const awsConnector = defineConnector({
  manifest: {
    id: "aws",
    name: "AWS",
    description: "AWS CodePipeline runs, ECS deployments and CloudWatch alarms (one account and region per connection).",
    icon: "cloud",
    credentialsUrl: "https://console.aws.amazon.com/iam/home#/security_credentials",
    credentials: [
      { key: "accessKeyId", label: "Access key ID", required: true, placeholder: "AKIA…", help: "A read-only IAM user — see the policy below." },
      { key: "secretAccessKey", label: "Secret access key", secret: true, required: true },
      {
        key: "region",
        label: "Region",
        required: true,
        placeholder: "eu-west-1",
        help: `One connection reads one region (${REGIONS}) — add another connection for another region or account. Policy: codepipeline:ListPipelines, codepipeline:ListPipelineExecutions, ecs:ListClusters, ecs:ListServices, ecs:DescribeServices, cloudwatch:DescribeAlarms (resource "*").`,
      },
      { key: "sessionToken", label: "Session token", secret: true, help: "Optional — only for temporary credentials (AWS SSO, assumed roles)." },
    ],
    detect: {
      files: ["buildspec.yml", "appspec.yml", "appspec.yaml", "cdk.json", "samconfig.toml", "task-definition.json", "ecs-params.yml", "serverless.yml"],
      dependencies: ["aws-cdk-lib", "aws-cdk", "aws-sdk", "@aws-sdk/client-ecs", "@aws-sdk/client-codepipeline", "@aws-sdk/client-cloudwatch", "boto3"],
      patterns: [
        "AWS region (AWS_REGION, aws-region in GitHub workflows, `region` in cdk.json / samconfig.toml)",
        "ECS cluster and service names (ecs deploy actions, task-definition.json `family`, CDK `Cluster` / `FargateService`) — report them as identifiers.cluster and identifiers.service (BoDash binds a repository by them)",
        "CodePipeline pipeline names (CDK `CodePipeline({ pipelineName })`, CloudFormation `AWS::CodePipeline::Pipeline`) — report as identifiers.pipeline",
        "CloudWatch alarm name prefix, if alarms follow one — identifiers.alarmPrefix",
      ],
    },
    resources: [
      {
        id: "pipeline-runs",
        title: "Pipeline runs",
        description:
          "CodePipeline executions, newest first. CodePipeline knows the source revision, not a branch (`branch` is empty; `commitSha` is the revision id). Without a pipeline it reads up to 25 pipelines of the account.",
        entity: "pipeline-run",
        params: [{ key: "pipeline", label: "Pipeline name — filled from the scope's repositories", example: "storefront-web-release" }],
      },
      {
        id: "deployments",
        title: "ECS deployments",
        description:
          "Deployments of ECS services (the current one and the ones it replaced), newest first; `project` = service name, `refs` = task definition. `environment` is read off the cluster's name (dev/test → development, staging/qa/preview → preview, otherwise production). Without a cluster it reads up to 10 clusters.",
        entity: "deployment",
        params: [
          { key: "cluster", label: "ECS cluster name — filled from the scope's repositories", example: "acme-prod" },
          { key: "service", label: "ECS service name — filled from the scope's repositories", example: "storefront-web" },
        ],
      },
      {
        id: "alarms",
        title: "CloudWatch alarms",
        description: "CloudWatch metric and composite alarms as monitors: ALARM = down, OK = up, INSUFFICIENT_DATA = pending. `target` = namespace/metric.",
        entity: "monitor",
        params: [
          { key: "state", label: "Only alarms in this state: OK | ALARM | INSUFFICIENT_DATA", example: "ALARM" },
          { key: "prefix", label: "Only alarms whose name starts with this", example: "storefront-" },
        ],
      },
    ],
    templates: [
      {
        id: "aws-pipelines",
        title: "AWS pipelines",
        description: "CodePipeline: what passed, what failed and what is running.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            {
              id: "kpis",
              block: "stat-row",
              source: aws("pipeline-runs", { range: { last: "7d" }, transform: { aggregate: [count("failed", "status", ["failure"]), count("running", "status", ["in_progress", "queued"])] } }),
              props: { items: [{ field: "failed", label: "Failed (7d)", tone: "danger" }, { field: "running", label: "Running now", tone: "warning" }] },
              layout: { w: 12 },
            },
            { id: "runs", block: "list", source: aws("pipeline-runs"), props: { ...runItem, limit: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          {
            id: "kpis",
            block: "stat-row",
            source: aws("pipeline-runs", { range: { last: "7d" }, transform: { aggregate: [count("passed", "status", ["success"]), count("failed", "status", ["failure"]), count("running", "status", ["in_progress", "queued"])] } }),
            props: { items: [{ field: "passed", label: "Passed (7d)", tone: "success" }, { field: "failed", label: "Failed (7d)", tone: "danger" }, { field: "running", label: "Running now", tone: "warning" }] },
            layout: { w: 12 },
          },
          {
            id: "per-day",
            title: "Runs per day (14d)",
            block: "chart",
            source: aws("pipeline-runs", { range: { last: "14d" }, transform: { groupBy: { field: "startedAt", bucket: "day" }, aggregate: [count("passed", "status", ["success"]), count("failed", "status", ["failure"])] } }),
            props: { type: "bar", stacked: true, series: [{ field: "passed", label: "Passed", tone: "success" }, { field: "failed", label: "Failed", tone: "danger" }], height: 180 },
            layout: { w: 12 },
          },
          { id: "runs", title: "Executions", block: "list", source: aws("pipeline-runs"), props: runItem, layout: { w: 12 } },
        ],
      },
      {
        id: "aws-ecs-deployments",
        title: "ECS deployments",
        description: "What is rolling out on ECS, what failed and how long rollouts take.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 4 },
          widgets: [
            {
              id: "kpis",
              block: "stat-row",
              source: aws("deployments", { range: { last: "7d" }, transform: { aggregate: [count("rolling", "status", ["building", "queued"]), count("failed", "status", ["error"])] } }),
              props: { items: [{ field: "rolling", label: "Rolling out", tone: "warning" }, { field: "failed", label: "Failed (7d)", tone: "danger" }] },
              layout: { w: 12 },
            },
            { id: "deployments", block: "table", source: aws("deployments"), props: { columns: cardColumns(deploymentColumns, ["status", "environment", "createdAt"]), pageSize: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          {
            id: "kpis",
            block: "stat-row",
            source: aws("deployments", { range: { last: "7d" }, transform: { aggregate: [count("shipped", "status", ["ready"]), count("rolling", "status", ["building", "queued"]), count("failed", "status", ["error"])] } }),
            props: { items: [{ field: "shipped", label: "Completed (7d)", tone: "success" }, { field: "rolling", label: "Rolling out", tone: "warning" }, { field: "failed", label: "Failed (7d)", tone: "danger" }] },
            layout: { w: 12 },
          },
          { id: "deployments", title: "Deployments", block: "table", source: aws("deployments"), props: { columns: deploymentColumns }, layout: { w: 12 } },
        ],
      },
      {
        id: "aws-alarms",
        title: "CloudWatch alarms",
        description: "Which alarms are firing, and for how long.",
        createdBy: "template",
        cards: [{
          id: "summary",
          size: { w: 4, h: 3 },
          widgets: [
            {
              id: "kpis",
              block: "stat-row",
              source: aws("alarms", { transform: { aggregate: [count("firing", "status", ["down"]), count("ok", "status", ["up"])] } }),
              props: { items: [{ field: "firing", label: "In alarm", tone: "danger" }, { field: "ok", label: "OK", tone: "success" }] },
              layout: { w: 12 },
            },
            { id: "firing", block: "table", source: aws("alarms", { params: { state: "ALARM" } }), props: { columns: cardColumns(alarmColumns, ["status", "name", "statusSince"]), pageSize: 3 }, layout: { w: 12 } },
          ],
        }],
        widgets: [
          {
            id: "kpis",
            block: "stat-row",
            source: aws("alarms", { transform: { aggregate: [count("firing", "status", ["down"]), count("ok", "status", ["up"]), count("nodata", "status", ["pending"])] } }),
            props: { items: [{ field: "firing", label: "In alarm", tone: "danger" }, { field: "ok", label: "OK", tone: "success" }, { field: "nodata", label: "Insufficient data", tone: "warning" }] },
            layout: { w: 12 },
          },
          { id: "alarms", title: "Alarms", block: "table", source: aws("alarms"), props: { columns: alarmColumns }, layout: { w: 12 } },
        ],
      },
    ],
  },
  bind: {
    // The scan's identifiers for AWS; the account and region live in the connection.
    repo: perValue((v) => ({ pipeline: v.ids.pipeline, cluster: v.ids.cluster, service: v.ids.service, prefix: v.ids.alarmPrefix })),
  },
  async fetch(resource, params, { credentials, mode, http, hint, range }) {
    if (mode === "live" && credentials?.accessKeyId && credentials.secretAccessKey) {
      const region = credentials.region?.trim()
      if (!region) throw new Error("AWS: the region is missing — add it to the connection (Connections › AWS)")
      const ctx: AwsCtx = {
        accessKeyId: credentials.accessKeyId.trim(),
        secretAccessKey: credentials.secretAccessKey.trim(),
        sessionToken: credentials.sessionToken?.trim() || undefined,
        region,
        http: http ?? fetch,
        all: hint?.pages === "all",
        range,
      }
      switch (resource) {
        case "pipeline-runs":
          return fetchPipelineRuns(ctx, { pipeline: params.pipeline })
        case "deployments":
          return fetchDeployments(ctx, { cluster: params.cluster, service: params.service })
        case "alarms":
          return fetchAlarms(ctx, { state: params.state, prefix: params.prefix })
        default:
          throw new Error(`aws: unknown resource "${resource}"`)
      }
    }
    let data: Entity[]
    switch (resource) {
      case "pipeline-runs":
        data = pipelineRuns.filter((r) => !params.pipeline || r.name === params.pipeline)
        break
      case "deployments":
        data = deployments.filter((d) => {
          const at = deploymentClusters.get(d.id)
          return (!params.cluster || at?.cluster === params.cluster) && (!params.service || d.project === params.service)
        })
        break
      case "alarms":
        data = alarms.filter((a) => (!params.state || a.status === ({ OK: "up", ALARM: "down", INSUFFICIENT_DATA: "pending" } as Record<string, string>)[params.state.toUpperCase()]) && (!params.prefix || a.name.startsWith(params.prefix)))
        break
      default:
        throw new Error(`aws: unknown resource "${resource}"`)
    }
    return data
  },
})
