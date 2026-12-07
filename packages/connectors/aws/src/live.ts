import { isQueryBudgetError, MAX_PAGES, type Deployment, type FetchResult, type Monitor, type PipelineRun } from "@bodash-app/sdk"
import { signRequest } from "./sign"
import { child, members, parseXml, text, type XmlNode } from "./xml"

/**
 * Live AWS client: CodePipeline (JSON protocol), ECS (JSON protocol) and CloudWatch alarms (Query protocol, XML),
 * each call signed with SigV4 (`sign.ts`) and sent through `ctx.http`. Read-only; maps responses onto core entities.
 * One connection = one account in one region.
 */

export interface AwsCtx {
  accessKeyId: string
  secretAccessKey: string
  sessionToken?: string
  region: string
  /** The Portal's per-connection HTTP (rate limit, budget, SSRF guard); global fetch outside the Portal. */
  http: (url: string | URL, init?: RequestInit) => Promise<Response>
  /** Follow pagination (up to MAX_PAGES) — the widget filters or aggregates the data. */
  all?: boolean
  /** The widget's window: date field + ISO bounds — paging stops once a whole page lies before `since`. */
  range?: { field?: string; since?: string; until?: string }
  /** Clock for the signature (tests). */
  now?: number
}

/** Targets read when no pipeline / cluster / service is named — every one costs requests of the widget's budget. */
export const MAX_PIPELINES = 25
export const MAX_CLUSTERS = 10
export const MAX_SERVICES = 50

const iso = (epochSeconds: unknown) => (typeof epochSeconds === "number" && Number.isFinite(epochSeconds) ? new Date(epochSeconds * 1000).toISOString() : undefined)
/** A console link; the region goes into the query, ahead of any `#fragment` (CloudWatch's alarm page lives in one). */
const consoleUrl = (ctx: Pick<AwsCtx, "region">, path: string) => {
  const [page, fragment] = path.split("#", 2)
  return `https://${ctx.region}.console.aws.amazon.com/${page}?region=${ctx.region}${fragment === undefined ? "" : `#${fragment}`}`
}

async function send(ctx: AwsCtx, service: string, headers: Record<string, string>, body: string): Promise<Response> {
  const url = new URL(`https://${service}.${ctx.region}.amazonaws.com/`)
  const signed = signRequest({ method: "POST", url, headers, body, service, region: ctx.region, accessKeyId: ctx.accessKeyId, secretAccessKey: ctx.secretAccessKey, sessionToken: ctx.sessionToken, now: new Date(ctx.now ?? Date.now()) })
  return ctx.http(url, { method: "POST", headers: signed, body })
}

const fail = (service: string, action: string, status: number, code: string | undefined, message: string | undefined, statusText: string) =>
  new Error(`AWS ${service} ${action}: ${status}${code ? ` ${code}` : ""}: ${message || statusText}`)

/** One JSON-protocol call (`X-Amz-Target`). Errors carry the status, the exception name and AWS's message — never the keys. */
async function json<T>(ctx: AwsCtx, service: "codepipeline" | "ecs", prefix: string, action: string, payload: object): Promise<T> {
  const res = await send(ctx, service, { "content-type": "application/x-amz-json-1.1", "x-amz-target": `${prefix}.${action}` }, JSON.stringify(payload))
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { __type?: string; message?: string; Message?: string } | null
    throw fail(service, action, res.status, err?.__type?.split("#").pop(), err?.message ?? err?.Message, res.statusText)
  }
  return (await res.json()) as T
}

/** One Query-protocol call (form body, XML response). */
async function query(ctx: AwsCtx, service: "monitoring", version: string, action: string, params: Record<string, string | undefined>): Promise<XmlNode> {
  const form = new URLSearchParams({ Action: action, Version: version })
  for (const [k, v] of Object.entries(params)) if (v !== undefined) form.set(k, v)
  const res = await send(ctx, service, { "content-type": "application/x-www-form-urlencoded; charset=utf-8" }, form.toString())
  const xml = await res.text()
  if (!res.ok) {
    const e = child(parseXml(xml), "Error")
    throw fail(service, action, res.status, text(e, "Code"), text(e, "Message"), res.statusText)
  }
  return parseXml(xml)
}

/** The truncation rule of every fetch here: a spent request budget ends the work with what was read — unless nothing was. */
function budgetEnds(err: unknown, readSoFar: number): true {
  if (isQueryBudgetError(err) && readSoFar > 0) return true
  throw err
}

// ---- CodePipeline ----------------------------------------------------------------

const CP = "CodePipeline_20150709"

interface ApiExecution {
  pipelineExecutionId: string
  status?: string
  startTime?: number
  lastUpdateTime?: number
  trigger?: { triggerType?: string; triggerDetail?: string }
  sourceRevisions?: { revisionId?: string; revisionSummary?: string; revisionUrl?: string }[]
}

const RUN_STATUS: Record<string, PipelineRun["status"]> = {
  InProgress: "in_progress",
  Stopping: "in_progress",
  Succeeded: "success",
  Failed: "failure",
  Cancelled: "cancelled",
  Stopped: "cancelled",
  Superseded: "cancelled",
}

export function mapExecution(ctx: Pick<AwsCtx, "region">, pipeline: string, e: ApiExecution): PipelineRun {
  const status = RUN_STATUS[e.status ?? ""] ?? "queued"
  const started = iso(e.startTime) ?? new Date(0).toISOString()
  const rev = e.sourceRevisions?.[0]
  const done = status !== "in_progress" && status !== "queued" && e.startTime !== undefined && e.lastUpdateTime !== undefined
  return {
    kind: "pipeline-run",
    id: e.pipelineExecutionId,
    provider: "aws",
    name: pipeline,
    status,
    // CodePipeline knows the source revision, not a branch.
    branch: "",
    commitSha: rev?.revisionId ?? "",
    event: e.trigger?.triggerType,
    startedAt: started,
    durationSec: done ? Math.max(0, Math.round(e.lastUpdateTime! - e.startTime!)) : undefined,
    url: consoleUrl(ctx, `codesuite/codepipeline/pipelines/${encodeURIComponent(pipeline)}/executions/${e.pipelineExecutionId}/timeline`),
    refs: rev?.revisionId ? [rev.revisionId] : [],
  }
}

export async function listPipelineNames(ctx: AwsCtx): Promise<{ names: string[]; more: boolean }> {
  const out: string[] = []
  let token: string | undefined
  for (let page = 0; page < (ctx.all ? MAX_PAGES : 1); page++) {
    const res = await json<{ pipelines?: { name: string }[]; nextToken?: string }>(ctx, "codepipeline", CP, "ListPipelines", { maxResults: 1000, ...(token ? { nextToken: token } : {}) })
    out.push(...(res.pipelines ?? []).map((p) => p.name))
    token = res.nextToken
    if (!token || out.length > MAX_PIPELINES) break
  }
  return { names: out.slice(0, MAX_PIPELINES), more: out.length > MAX_PIPELINES || Boolean(token) }
}

/** Executions of one pipeline, newest first. Paging stops at the end, MAX_PAGES, or the first page lying wholly before `range.since`. */
async function executionsOf(ctx: AwsCtx, pipeline: string): Promise<{ items: PipelineRun[]; more: boolean }> {
  const since = ctx.range?.since ? Date.parse(ctx.range.since) : undefined
  const items: PipelineRun[] = []
  let token: string | undefined
  for (let page = 0; page < (ctx.all ? MAX_PAGES : 1); page++) {
    let res: { pipelineExecutionSummaries?: ApiExecution[]; nextToken?: string }
    try {
      res = await json(ctx, "codepipeline", CP, "ListPipelineExecutions", { pipelineName: pipeline, maxResults: ctx.all ? 100 : 25, ...(token ? { nextToken: token } : {}) })
    } catch (err) {
      return { items, more: budgetEnds(err, items.length) }
    }
    const batch = res.pipelineExecutionSummaries ?? []
    items.push(...batch.map((e) => mapExecution(ctx, pipeline, e)))
    token = res.nextToken
    if (!token) return { items, more: false }
    if (since !== undefined && batch.length && batch.every((e) => (e.startTime ?? Infinity) * 1000 < since)) return { items, more: false }
  }
  return { items, more: Boolean(token) }
}

export async function fetchPipelineRuns(ctx: AwsCtx, p: { pipeline?: string }): Promise<FetchResult> {
  const listed = p.pipeline ? { names: [p.pipeline], more: false } : await listPipelineNames(ctx)
  const data: PipelineRun[] = []
  let truncated = listed.more
  for (const name of listed.names) {
    try {
      const { items, more } = await executionsOf(ctx, name)
      data.push(...items)
      truncated ||= more
    } catch (err) {
      if (data.length === 0 && listed.names.length === 1) throw err
      truncated = budgetEnds(err, data.length)
      break
    }
  }
  return { data: data.sort((a, b) => b.startedAt.localeCompare(a.startedAt)), truncated }
}

// ---- ECS -------------------------------------------------------------------------

const ECS = "AmazonEC2ContainerServiceV20141113"

interface ApiDeployment {
  id: string
  status?: string
  rolloutState?: string
  rolloutStateReason?: string
  taskDefinition?: string
  desiredCount?: number
  runningCount?: number
  failedTasks?: number
  createdAt?: number
  updatedAt?: number
}
interface ApiService {
  serviceName: string
  clusterArn?: string
  deployments?: ApiDeployment[]
}

/** BoDash knows production / preview / development; ECS has no such thing, so it is read off the cluster's name (unknown = production). */
export function environmentOf(cluster: string): Deployment["environment"] {
  const n = cluster.toLowerCase()
  if (/(^|[-_./])(dev|development|test|sandbox)([-_./]|$)/.test(n)) return "development"
  if (/(^|[-_./])(stag|staging|stage|preview|qa|uat|pre|preprod)([-_./]|$)/.test(n)) return "preview"
  return "production"
}

export function mapDeployment(ctx: Pick<AwsCtx, "region">, cluster: string, service: string, d: ApiDeployment): Deployment {
  const settled = d.rolloutState === "COMPLETED" || d.rolloutState === "FAILED"
  const status: Deployment["status"] =
    d.rolloutState === "FAILED" ? "error"
    : d.rolloutState === "IN_PROGRESS" ? "building"
    : d.rolloutState === "COMPLETED" ? "ready"
    // No rollout state (classic load balancer, other controllers): the primary one is ready once its tasks run.
    : d.status === "PRIMARY" ? ((d.runningCount ?? 0) >= (d.desiredCount ?? 0) ? "ready" : "building")
    : "ready"
  const taskDef = d.taskDefinition?.split("/").pop()
  const created = iso(d.createdAt) ?? new Date(0).toISOString()
  return {
    kind: "deployment",
    id: d.id,
    provider: "aws",
    project: service,
    environment: environmentOf(cluster),
    status,
    commitMessage: d.rolloutStateReason,
    createdAt: created,
    durationSec: settled && d.createdAt !== undefined && d.updatedAt !== undefined ? Math.max(0, Math.round(d.updatedAt - d.createdAt)) : undefined,
    url: consoleUrl(ctx, `ecs/v2/clusters/${encodeURIComponent(cluster)}/services/${encodeURIComponent(service)}/deployments`),
    refs: taskDef ? [taskDef] : [],
  }
}

const tail = (arn: string) => arn.split("/").pop() ?? arn

async function clusterNames(ctx: AwsCtx): Promise<{ names: string[]; more: boolean }> {
  const res = await json<{ clusterArns?: string[]; nextToken?: string }>(ctx, "ecs", ECS, "ListClusters", { maxResults: 100 })
  const all = (res.clusterArns ?? []).map(tail)
  return { names: all.slice(0, MAX_CLUSTERS), more: all.length > MAX_CLUSTERS || Boolean(res.nextToken) }
}

async function serviceNames(ctx: AwsCtx, cluster: string): Promise<{ names: string[]; more: boolean }> {
  const out: string[] = []
  let token: string | undefined
  for (let page = 0; page < (ctx.all ? MAX_PAGES : 1); page++) {
    const res = await json<{ serviceArns?: string[]; nextToken?: string }>(ctx, "ecs", ECS, "ListServices", { cluster, maxResults: 100, ...(token ? { nextToken: token } : {}) })
    out.push(...(res.serviceArns ?? []).map(tail))
    token = res.nextToken
    if (!token || out.length >= MAX_SERVICES) break
  }
  return { names: out.slice(0, MAX_SERVICES), more: out.length > MAX_SERVICES || Boolean(token) }
}

export async function fetchDeployments(ctx: AwsCtx, p: { cluster?: string; service?: string }): Promise<FetchResult> {
  const clusters = p.cluster ? { names: [p.cluster], more: false } : await clusterNames(ctx)
  const data: Deployment[] = []
  let truncated = clusters.more
  try {
    for (const cluster of clusters.names) {
      const services = p.service ? { names: [p.service], more: false } : await serviceNames(ctx, cluster)
      truncated ||= services.more
      // DescribeServices takes up to 10 services.
      for (let i = 0; i < services.names.length; i += 10) {
        const res = await json<{ services?: ApiService[]; failures?: { arn?: string; reason?: string }[] }>(ctx, "ecs", ECS, "DescribeServices", { cluster, services: services.names.slice(i, i + 10) })
        for (const s of res.services ?? []) for (const d of s.deployments ?? []) data.push(mapDeployment(ctx, cluster, s.serviceName, d))
        if (p.service && !(res.services ?? []).length && res.failures?.length) throw new Error(`AWS ecs DescribeServices: ${res.failures[0]!.reason ?? "service not found"} (${p.service} in cluster ${cluster})`)
      }
    }
  } catch (err) {
    truncated = budgetEnds(err, data.length)
  }
  return { data: data.sort((a, b) => b.createdAt.localeCompare(a.createdAt)), truncated }
}

// ---- CloudWatch alarms -------------------------------------------------------------

const CW_VERSION = "2010-08-01"
const ALARM_STATE: Record<string, Monitor["status"]> = { OK: "up", ALARM: "down", INSUFFICIENT_DATA: "pending" }
const STATES = Object.keys(ALARM_STATE)

const timestamp = (s: string | undefined) => {
  const t = s ? Date.parse(s) : NaN
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined
}

export function mapAlarm(ctx: Pick<AwsCtx, "region">, a: XmlNode): Monitor {
  const name = text(a, "AlarmName") ?? "(unnamed alarm)"
  const namespace = text(a, "Namespace")
  const metric = text(a, "MetricName")
  const updated = timestamp(text(a, "StateUpdatedTimestamp")) ?? timestamp(text(a, "AlarmConfigurationUpdatedTimestamp")) ?? new Date(0).toISOString()
  return {
    kind: "monitor",
    id: text(a, "AlarmArn") ?? name,
    provider: "aws",
    name,
    // A CloudWatch alarm watches a metric, not a URL: none of the check types fits.
    type: "other",
    target: namespace && metric ? `${namespace}/${metric}` : text(a, "AlarmRule"),
    status: ALARM_STATE[text(a, "StateValue") ?? ""] ?? "pending",
    service: namespace,
    statusSince: timestamp(text(a, "StateTransitionedTimestamp")) ?? updated,
    lastCheckedAt: updated,
    url: consoleUrl(ctx, `cloudwatch/home#alarmsV2:alarm/${encodeURIComponent(name)}`),
    refs: [],
  }
}

export async function fetchAlarms(ctx: AwsCtx, p: { state?: string; prefix?: string }): Promise<FetchResult> {
  const state = p.state?.trim().toUpperCase()
  if (state && !STATES.includes(state)) throw new Error(`aws: unknown alarm state "${p.state}" (use ${STATES.join(" | ")})`)
  const read = async (types: string[]) => {
    const data: Monitor[] = []
    let token: string | undefined
    for (let page = 0; page < (ctx.all ? MAX_PAGES : 1); page++) {
      const params: Record<string, string | undefined> = { MaxRecords: "100", StateValue: state, AlarmNamePrefix: p.prefix?.trim() || undefined, NextToken: token }
      types.forEach((t, i) => (params[`AlarmTypes.member.${i + 1}`] = t))
      let doc: XmlNode
      try {
        doc = await query(ctx, "monitoring", CW_VERSION, "DescribeAlarms", params)
      } catch (err) {
        return { data, truncated: budgetEnds(err, data.length) }
      }
      const result = child(doc, "DescribeAlarmsResult")
      data.push(...[...members(result, "MetricAlarms"), ...members(result, "CompositeAlarms")].map((a) => mapAlarm(ctx, a)))
      token = text(result, "NextToken")
      if (!token) return { data, truncated: false }
    }
    return { data, truncated: Boolean(token) }
  }
  try {
    return await read(["MetricAlarm", "CompositeAlarm"])
  } catch (err) {
    // Composite alarms need cloudwatch:DescribeAlarms on "*": with a narrower policy, metric alarms are still worth showing.
    if (err instanceof Error && /AccessDenied/.test(err.message)) return read(["MetricAlarm"])
    throw err
  }
}
