import { MAX_PAGES, QueryBudgetError } from "@bodash-app/sdk"
import { describe, expect, it } from "vitest"
import { environmentOf, fetchAlarms, fetchDeployments, fetchPipelineRuns, mapAlarm, MAX_CLUSTERS, MAX_PIPELINES, type AwsCtx } from "./live"
import { child, members, parseXml, text } from "./xml"

const NOW = Date.parse("2026-12-03T12:00:00Z")
const epoch = (hoursAgo: number) => (NOW - hoursAgo * 3_600_000) / 1000

interface Call {
  url: URL
  headers: Record<string, string>
  body: string
  target?: string
  json: Record<string, unknown>
}

/** A fake AWS: `reply` gets every request (already parsed) and returns a Response; all calls are recorded. */
function fake(reply: (c: Call, n: number) => Response | object) {
  const calls: Call[] = []
  const http = async (url: string | URL, init?: RequestInit) => {
    const headers = init?.headers as Record<string, string>
    const body = String(init?.body ?? "")
    let json: Record<string, unknown> = {}
    try {
      json = JSON.parse(body)
    } catch {}
    const call: Call = { url: new URL(String(url)), headers, body, target: headers["x-amz-target"], json }
    calls.push(call)
    const r = reply(call, calls.length)
    return r instanceof Response ? r : new Response(JSON.stringify(r), { headers: { "content-type": "application/x-amz-json-1.1" } })
  }
  return { http, calls }
}
const ctx = (http: AwsCtx["http"], extra: Partial<AwsCtx> = {}): AwsCtx => ({ accessKeyId: "AKIAEXAMPLE", secretAccessKey: "secret-key", region: "eu-west-1", http, now: NOW, ...extra })
const xml = (body: string, status = 200) => new Response(body, { status })

const exec = (id: string, status: string, hoursAgo: number, extra: object = {}) => ({
  pipelineExecutionId: id,
  status,
  startTime: epoch(hoursAgo),
  lastUpdateTime: epoch(hoursAgo) + 120.4,
  trigger: { triggerType: "Webhook" },
  sourceRevisions: [{ revisionId: "abc123", revisionSummary: "fix" }],
  ...extra,
})

describe("requests", () => {
  it("are signed POSTs to the service's regional endpoint, JSON protocol", async () => {
    const { http, calls } = fake(() => ({ pipelineExecutionSummaries: [] }))
    await fetchPipelineRuns(ctx(http), { pipeline: "web" })
    const [c] = calls
    expect(c!.url.href).toBe("https://codepipeline.eu-west-1.amazonaws.com/")
    expect(c!.target).toBe("CodePipeline_20150709.ListPipelineExecutions")
    expect(c!.headers["content-type"]).toBe("application/x-amz-json-1.1")
    expect(c!.headers["x-amz-date"]).toBe("20261203T120000Z")
    expect(c!.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE\/20261203\/eu-west-1\/codepipeline\/aws4_request, SignedHeaders=content-type;host;x-amz-date;x-amz-target, Signature=[0-9a-f]{64}$/)
    expect(JSON.stringify(c)).not.toContain("secret-key")
  })

  it("send a session token when there is one", async () => {
    const { http, calls } = fake(() => ({ pipelineExecutionSummaries: [] }))
    await fetchPipelineRuns(ctx(http, { sessionToken: "tok" }), { pipeline: "web" })
    expect(calls[0]!.headers["x-amz-security-token"]).toBe("tok")
    expect(calls[0]!.headers.authorization).toContain("x-amz-security-token")
  })

  it("name the status, service, action and exception on an error — never the keys", async () => {
    const { http } = fake(() => new Response(JSON.stringify({ __type: "com.amazon.coral.service#AccessDeniedException", message: "User is not authorized to perform: codepipeline:ListPipelines" }), { status: 400 }))
    const err = await fetchPipelineRuns(ctx(http), {}).catch((e: Error) => e)
    expect((err as Error).message).toBe("AWS codepipeline ListPipelines: 400 AccessDeniedException: User is not authorized to perform: codepipeline:ListPipelines")
    expect((err as Error).message).not.toContain("secret-key")
    const odd = fake(() => new Response("<html>", { status: 503, statusText: "Service Unavailable" }))
    await expect(fetchPipelineRuns(ctx(odd.http), { pipeline: "x" })).rejects.toThrow("AWS codepipeline ListPipelineExecutions: 503: Service Unavailable")
  })
})

describe("fetchPipelineRuns", () => {
  it("maps executions: status, revision, duration only when finished, console link", async () => {
    const { http } = fake(() => ({
      pipelineExecutionSummaries: [exec("e1", "Succeeded", 2), exec("e2", "InProgress", 1), exec("e3", "Superseded", 5), exec("e4", "Failed", 6, { sourceRevisions: [] })],
    }))
    const { data, truncated } = await fetchPipelineRuns(ctx(http), { pipeline: "web-release" })
    expect(truncated).toBe(false)
    const runs = data as unknown as Record<string, unknown>[]
    expect(runs.map((r) => [r.id, r.status])).toEqual([["e2", "in_progress"], ["e1", "success"], ["e3", "cancelled"], ["e4", "failure"]]) // newest first
    expect(runs.find((r) => r.id === "e1")).toMatchObject({
      kind: "pipeline-run",
      provider: "aws",
      name: "web-release",
      branch: "",
      commitSha: "abc123",
      event: "Webhook",
      startedAt: new Date(epoch(2) * 1000).toISOString(),
      durationSec: 120,
      refs: ["abc123"],
      url: "https://eu-west-1.console.aws.amazon.com/codesuite/codepipeline/pipelines/web-release/executions/e1/timeline?region=eu-west-1",
    })
    expect(runs.find((r) => r.id === "e2")!.durationSec).toBeUndefined()
    expect(runs.find((r) => r.id === "e4")).toMatchObject({ commitSha: "", refs: [] })
  })

  it("without a pipeline reads the account's pipelines (at most 25) and says when it skipped some", async () => {
    const names = Array.from({ length: MAX_PIPELINES + 3 }, (_, i) => ({ name: `p${i}` }))
    const { http, calls } = fake((c) => (c.target?.endsWith("ListPipelines") ? { pipelines: names } : { pipelineExecutionSummaries: [exec(`${c.json.pipelineName}-1`, "Succeeded", 1)] }))
    const { data, truncated } = await fetchPipelineRuns(ctx(http), {})
    expect(data).toHaveLength(MAX_PIPELINES)
    expect(truncated).toBe(true)
    expect(calls.filter((c) => c.target?.endsWith("ListPipelineExecutions"))).toHaveLength(MAX_PIPELINES)
  })

  it("reads one page of 25, or with `all` follows nextToken in pages of 100", async () => {
    const paged = (c: Call) => (c.json.nextToken === "t2" ? { pipelineExecutionSummaries: [exec("b", "Succeeded", 3)] } : { pipelineExecutionSummaries: [exec("a", "Succeeded", 1)], nextToken: "t2" })
    const one = fake(paged)
    expect((await fetchPipelineRuns(ctx(one.http), { pipeline: "p" })).truncated).toBe(true)
    expect(one.calls).toHaveLength(1)
    expect(one.calls[0]!.json.maxResults).toBe(25)
    const all = fake(paged)
    const res = await fetchPipelineRuns(ctx(all.http, { all: true }), { pipeline: "p" })
    expect(res.data).toHaveLength(2)
    expect(res.truncated).toBe(false)
    expect(all.calls.map((c) => [c.json.maxResults, c.json.nextToken])).toEqual([[100, undefined], [100, "t2"]])
  })

  it("stops paging at MAX_PAGES", async () => {
    const { http, calls } = fake(() => ({ pipelineExecutionSummaries: [exec("x", "Succeeded", 1)], nextToken: "more" }))
    const res = await fetchPipelineRuns(ctx(http, { all: true }), { pipeline: "p" })
    expect(calls).toHaveLength(MAX_PAGES)
    expect(res.truncated).toBe(true)
  })

  it("stops once a whole page lies before the window", async () => {
    const { http, calls } = fake((c) => (c.json.nextToken ? { pipelineExecutionSummaries: [exec("never", "Succeeded", 1)] } : { pipelineExecutionSummaries: [exec("old1", "Succeeded", 500), exec("old2", "Succeeded", 600)], nextToken: "t" }))
    const res = await fetchPipelineRuns(ctx(http, { all: true, range: { since: new Date(NOW - 7 * 86_400_000).toISOString() } }), { pipeline: "p" })
    expect(calls).toHaveLength(1)
    expect(res.truncated).toBe(false)
  })

  it("keeps going when a page still reaches into the window, whatever the order inside it", async () => {
    const { http, calls } = fake((c) => (c.json.nextToken ? { pipelineExecutionSummaries: [exec("c", "Succeeded", 30)] } : { pipelineExecutionSummaries: [exec("a", "Succeeded", 500), exec("b", "Succeeded", 10)], nextToken: "t" }))
    await fetchPipelineRuns(ctx(http, { all: true, range: { since: new Date(NOW - 7 * 86_400_000).toISOString() } }), { pipeline: "p" })
    expect(calls).toHaveLength(2)
  })

  it("ends with what it read when the widget's request budget runs out", async () => {
    const { http } = fake((c, n) => {
      if (n === 3) throw new QueryBudgetError("budget")
      return c.target?.endsWith("ListPipelines") ? { pipelines: [{ name: "a" }, { name: "b" }, { name: "c" }] } : { pipelineExecutionSummaries: [exec(`${c.json.pipelineName}-1`, "Succeeded", 1)] }
    })
    const res = await fetchPipelineRuns(ctx(http), {})
    expect(res.data).toHaveLength(1)
    expect(res.truncated).toBe(true)
  })

  it("lets a budget error through when nothing was read, and other errors always", async () => {
    await expect(fetchPipelineRuns(ctx(fake(() => { throw new QueryBudgetError("budget") }).http), { pipeline: "p" })).rejects.toBeInstanceOf(QueryBudgetError)
    const boom = new Error("network down")
    await expect(fetchPipelineRuns(ctx(fake(() => { throw boom }).http), { pipeline: "p" })).rejects.toBe(boom)
  })
})

describe("fetchDeployments", () => {
  const service = (name: string, deployments: object[]) => ({ serviceName: name, deployments })
  const dep = (id: string, status: string, extra: object = {}) => ({ id, status, taskDefinition: "arn:aws:ecs:eu-west-1:1:task-definition/web:84", desiredCount: 2, runningCount: 2, createdAt: epoch(3), updatedAt: epoch(3) + 90, ...extra })

  it("maps deployments: rollout state, task definition, duration for settled ones, environment from the cluster", async () => {
    const { http, calls } = fake(() => ({
      services: [
        service("web", [
          dep("d1", "PRIMARY", { rolloutState: "IN_PROGRESS", runningCount: 1 }),
          dep("d2", "ACTIVE", { rolloutState: "COMPLETED", createdAt: epoch(30), updatedAt: epoch(30) + 61 }),
          dep("d3", "INACTIVE", { rolloutState: "FAILED", rolloutStateReason: "circuit breaker", createdAt: epoch(60) }),
          dep("d4", "PRIMARY"), // no rollout state: running >= desired
          dep("d5", "PRIMARY", { runningCount: 0, createdAt: epoch(1) }),
        ]),
      ],
    }))
    const { data } = await fetchDeployments(ctx(http), { cluster: "acme-staging", service: "web" })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.target).toBe("AmazonEC2ContainerServiceV20141113.DescribeServices")
    expect(calls[0]!.json).toEqual({ cluster: "acme-staging", services: ["web"] })
    const rows = data as unknown as Record<string, unknown>[]
    expect(rows.map((r) => [r.id, r.status])).toEqual([["d5", "building"], ["d1", "building"], ["d4", "ready"], ["d2", "ready"], ["d3", "error"]])
    expect(rows.find((r) => r.id === "d2")).toMatchObject({ kind: "deployment", project: "web", environment: "preview", durationSec: 61, refs: ["web:84"] })
    expect(rows.find((r) => r.id === "d3")).toMatchObject({ commitMessage: "circuit breaker", durationSec: expect.any(Number) })
    expect(rows.find((r) => r.id === "d1")!.durationSec).toBeUndefined()
    expect(rows[0]!.url).toBe("https://eu-west-1.console.aws.amazon.com/ecs/v2/clusters/acme-staging/services/web/deployments?region=eu-west-1")
  })

  it("walks clusters → services → DescribeServices in batches of 10", async () => {
    const arns = Array.from({ length: 23 }, (_, i) => `arn:aws:ecs:eu-west-1:1:service/acme-prod/svc${i}`)
    const { http, calls } = fake((c) => {
      const t = c.target!.split(".").pop()
      if (t === "ListClusters") return { clusterArns: ["arn:aws:ecs:eu-west-1:1:cluster/acme-prod"] }
      if (t === "ListServices") return { serviceArns: arns }
      return { services: (c.json.services as string[]).map((n) => service(n, [dep(`${n}-d`, "PRIMARY", { rolloutState: "COMPLETED" })])) }
    })
    const { data, truncated } = await fetchDeployments(ctx(http), {})
    expect(calls.map((c) => c.target!.split(".").pop())).toEqual(["ListClusters", "ListServices", "DescribeServices", "DescribeServices", "DescribeServices"])
    expect((calls[2]!.json.services as string[]).length).toBe(10)
    expect((calls[4]!.json.services as string[]).length).toBe(3)
    expect(calls[1]!.json).toEqual({ cluster: "acme-prod", maxResults: 100 })
    expect(data).toHaveLength(23)
    expect(truncated).toBe(false)
  })

  it("reads at most 10 clusters and says so", async () => {
    const clusters = Array.from({ length: MAX_CLUSTERS + 2 }, (_, i) => `arn:aws:ecs:eu-west-1:1:cluster/c${i}`)
    const { http, calls } = fake((c) => {
      const t = c.target!.split(".").pop()
      return t === "ListClusters" ? { clusterArns: clusters } : t === "ListServices" ? { serviceArns: [] } : { services: [] }
    })
    const res = await fetchDeployments(ctx(http), {})
    expect(res.truncated).toBe(true)
    expect(calls.filter((c) => c.target!.endsWith("ListServices"))).toHaveLength(MAX_CLUSTERS)
  })

  it("names the service that was not found", async () => {
    const { http } = fake(() => ({ services: [], failures: [{ arn: "arn:…:service/web", reason: "MISSING" }] }))
    await expect(fetchDeployments(ctx(http), { cluster: "c", service: "web" })).rejects.toThrow("MISSING (web in cluster c)")
  })

  it("ends with what it read when the budget runs out", async () => {
    const { http } = fake((c, n) => {
      const t = c.target!.split(".").pop()
      if (n === 5) throw new QueryBudgetError("budget")
      return t === "ListClusters" ? { clusterArns: ["x/a", "x/b"] } : t === "ListServices" ? { serviceArns: ["x/s"] } : { services: [service("s", [dep(`d${n}`, "PRIMARY", { rolloutState: "COMPLETED" })])] }
    })
    const res = await fetchDeployments(ctx(http), {})
    expect(res.data).toHaveLength(1)
    expect(res.truncated).toBe(true)
  })
})

describe("environmentOf", () => {
  it("reads it off the cluster name", () => {
    expect(["acme-prod", "production", "shop", "payments-live"].map(environmentOf)).toEqual(["production", "production", "production", "production"])
    expect(["acme-staging", "qa-cluster", "preview-1", "acme-uat"].map(environmentOf)).toEqual(["preview", "preview", "preview", "preview"])
    expect(["acme-dev", "dev", "test-cluster", "acme_sandbox"].map(environmentOf)).toEqual(["development", "development", "development", "development"])
  })
})

describe("xml", () => {
  it("parses nested elements, entities, CDATA and self-closing tags", () => {
    const doc = parseXml(`<?xml version="1.0"?><R xmlns="http://x"><A><member><N>a &amp; b</N><E/></member><member><N><![CDATA[<c>]]></N></member></A></R>`)
    expect(members(doc, "A").map((m) => text(m, "N"))).toEqual(["a & b", "<c>"])
    expect(child(members(doc, "A")[0], "E")?.children).toEqual([])
    expect(text(doc, "Missing")).toBeUndefined()
  })
})

describe("fetchAlarms", () => {
  const alarm = (name: string, state: string, extra = "") =>
    `<member><AlarmName>${name}</AlarmName><AlarmArn>arn:aws:cloudwatch:eu-west-1:1:alarm:${name}</AlarmArn><StateValue>${state}</StateValue><Namespace>AWS/ECS</Namespace><MetricName>CPUUtilization</MetricName><StateUpdatedTimestamp>2026-12-03T10:00:00.000Z</StateUpdatedTimestamp><StateTransitionedTimestamp>2026-12-03T09:00:00.000Z</StateTransitionedTimestamp>${extra}</member>`
  const page = (metric: string, composite = "", next = "") =>
    xml(`<DescribeAlarmsResponse xmlns="http://monitoring.amazonaws.com/doc/2010-08-01/"><DescribeAlarmsResult><CompositeAlarms>${composite}</CompositeAlarms><MetricAlarms>${metric}</MetricAlarms>${next}</DescribeAlarmsResult></DescribeAlarmsResponse>`)

  it("sends a signed Query-protocol request", async () => {
    const { http, calls } = fake(() => page(""))
    await fetchAlarms(ctx(http), { state: "alarm", prefix: "web-" })
    const c = calls[0]!
    expect(c.url.href).toBe("https://monitoring.eu-west-1.amazonaws.com/")
    expect(c.headers["content-type"]).toBe("application/x-www-form-urlencoded; charset=utf-8")
    expect(c.headers.authorization).toContain("/eu-west-1/monitoring/aws4_request")
    const form = new URLSearchParams(c.body)
    expect(Object.fromEntries(form)).toEqual({ Action: "DescribeAlarms", Version: "2010-08-01", MaxRecords: "100", StateValue: "ALARM", AlarmNamePrefix: "web-", "AlarmTypes.member.1": "MetricAlarm", "AlarmTypes.member.2": "CompositeAlarm" })
  })

  it("maps metric and composite alarms onto monitors", async () => {
    const composite = `<member><AlarmName>web-down</AlarmName><AlarmRule>ALARM(a) OR ALARM(b)</AlarmRule><StateValue>ALARM</StateValue><StateUpdatedTimestamp>2026-12-03T11:00:00Z</StateUpdatedTimestamp></member>`
    const { http } = fake(() => page(alarm("web-cpu", "OK") + alarm("web-idle", "INSUFFICIENT_DATA"), composite))
    const { data } = await fetchAlarms(ctx(http), {})
    const rows = data as unknown as Record<string, unknown>[]
    expect(rows.map((r) => [r.name, r.status])).toEqual([["web-cpu", "up"], ["web-idle", "pending"], ["web-down", "down"]])
    expect(rows[0]).toEqual({
      kind: "monitor",
      id: "arn:aws:cloudwatch:eu-west-1:1:alarm:web-cpu",
      provider: "aws",
      name: "web-cpu",
      type: "other",
      target: "AWS/ECS/CPUUtilization",
      status: "up",
      service: "AWS/ECS",
      statusSince: "2026-12-03T09:00:00.000Z",
      lastCheckedAt: "2026-12-03T10:00:00.000Z",
      url: "https://eu-west-1.console.aws.amazon.com/cloudwatch/home?region=eu-west-1#alarmsV2:alarm/web-cpu",
      refs: [],
    })
    expect(rows[2]).toMatchObject({ id: "web-down", target: "ALARM(a) OR ALARM(b)", statusSince: "2026-12-03T11:00:00.000Z" })
  })

  it("survives an alarm without timestamps or state", () => {
    const m = mapAlarm({ region: "eu-west-1" }, parseXml("<member><AlarmName>x</AlarmName></member>"))
    expect(m).toMatchObject({ name: "x", status: "pending", statusSince: new Date(0).toISOString() })
  })

  it("follows NextToken with `all`, one page without", async () => {
    const paged = (c: Call) => (new URLSearchParams(c.body).get("NextToken") === "n2" ? page(alarm("b", "OK")) : page(alarm("a", "OK"), "", "<NextToken>n2</NextToken>"))
    const one = fake(paged)
    const first = await fetchAlarms(ctx(one.http), {})
    expect([first.data.length, first.truncated, one.calls.length]).toEqual([1, true, 1])
    const all = fake(paged)
    const res = await fetchAlarms(ctx(all.http, { all: true }), {})
    expect([res.data.length, res.truncated, all.calls.length]).toEqual([2, false, 2])
  })

  it("refuses an unknown state before calling AWS", async () => {
    const { http, calls } = fake(() => page(""))
    await expect(fetchAlarms(ctx(http), { state: "FIRING" })).rejects.toThrow('unknown alarm state "FIRING"')
    expect(calls).toHaveLength(0)
  })

  it("reads the error code and message from the XML", async () => {
    const { http } = fake(() => xml(`<ErrorResponse><Error><Type>Sender</Type><Code>InvalidClientTokenId</Code><Message>The security token included in the request is invalid.</Message></Error></ErrorResponse>`, 403))
    await expect(fetchAlarms(ctx(http), {})).rejects.toThrow("AWS monitoring DescribeAlarms: 403 InvalidClientTokenId: The security token included in the request is invalid.")
  })

  it("falls back to metric alarms when composite alarms are not allowed", async () => {
    const { http, calls } = fake((c) =>
      new URLSearchParams(c.body).has("AlarmTypes.member.2")
        ? xml(`<ErrorResponse><Error><Code>AccessDenied</Code><Message>not allowed</Message></Error></ErrorResponse>`, 403)
        : page(alarm("a", "OK")),
    )
    const res = await fetchAlarms(ctx(http), {})
    expect(res.data).toHaveLength(1)
    expect(calls).toHaveLength(2)
    expect(new URLSearchParams(calls[1]!.body).has("AlarmTypes.member.2")).toBe(false)
  })

  it("ends with what it read when the budget runs out", async () => {
    const { http } = fake((c, n) => (n === 2 ? (() => { throw new QueryBudgetError("budget") })() : page(alarm("a", "OK"), "", "<NextToken>n</NextToken>")))
    const res = await fetchAlarms(ctx(http, { all: true }), {})
    expect(res).toMatchObject({ truncated: true })
    expect(res.data).toHaveLength(1)
  })
})
