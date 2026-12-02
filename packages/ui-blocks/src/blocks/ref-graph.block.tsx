import { z } from "zod"
import { defineBlock } from "../define"
import { commits, deployments } from "../fixtures"
import { RefGraphView, type GraphCommit, type GraphDeploy } from "./ref-graph-view"

const props = z.object({
  maxCommits: z.number().int().min(1).max(50).optional().describe("How many linked commits to draw (default 20)"),
})

/** Deployment status → colour (theme tokens), as the sandbox block's tones. */
const STATUS_COLOR: Record<string, string> = {
  ready: "var(--success)",
  error: "var(--destructive)",
  building: "var(--warning)",
  queued: "var(--info)",
  canceled: "var(--muted-foreground)",
}

type Row = Record<string, unknown>
const refsOf = (r: Row) => (Array.isArray(r.refs) ? (r.refs as unknown[]).map(String) : [])

export default defineBlock({
  manifest: {
    id: "ref-graph",
    title: "JIRA ↔ commits ↔ deployments",
    description:
      "Graph of JIRA keys found in commit messages, the commits, and the deployments that shipped them (matched by commit SHA in the deployment's refs); keys on deployments link directly. Two sources: source = commits (list, e.g. github/commits with a range), sources.deploys = deployments (list, e.g. vercel/deployments with a range). Entities need `refs` (connectors fill them). Use it for traceability across systems; for plain lists use list / table.",
    accepts: "any",
    shapes: ["list"],
    inputs: {
      main: { shapes: ["list"], description: "commits" },
      deploys: { shapes: ["list"], description: "deployments" },
    },
    props,
    defaultWidth: 12,
    promotedFrom: { blockId: "ref-graph", versions: [2] },
    examples: [
      // From the sandbox block (v2): same props, same rows.
      {
        name: "Two weeks",
        props: { maxCommits: 20 },
        rows: [{ sha: "a1b2c3d", message: "PROJ-12 fix login", refs: ["PROJ-12"] }],
        inputs: { deploys: { rows: [{ id: "dpl_1", environment: "production", status: "ready", refs: ["a1b2c3d"] }] } },
      },
      {
        name: "Fixtures: a commit with a key and its deployment",
        props: {},
        rows: commits.map((c) => (c.sha === "a1b2c3d" ? { ...c, refs: ["SHOP-142"] } : c)),
        inputs: { deploys: { rows: deployments.map((d) => (d.commitSha === "a1b2c3d" ? { ...d, refs: ["a1b2c3d"] } : d)) } },
      },
    ],
  },
  Component: ({ rows, inputs, props: p, truncated }) => {
    const sha = (c: Row) => String(c.sha ?? c.id ?? "")
    const graphCommits: GraphCommit[] = rows.map((c) => ({
      id: String(c.id ?? ""),
      sha: sha(c),
      message: String(c.message ?? ""),
      refs: refsOf(c),
      url: typeof c.url === "string" ? c.url : undefined,
    }))
    const deployRows = (inputs?.deploys?.rows ?? []) as Row[]
    const graphDeploys: GraphDeploy[] = deployRows.map((d) => ({
      id: String(d.id ?? ""),
      label: `${d.environment ?? "deploy"} · ${d.status ?? ""}`,
      project: String(d.project ?? ""),
      refs: refsOf(d),
      color: STATUS_COLOR[String(d.status)],
    }))
    return <RefGraphView commits={graphCommits} deploys={graphDeploys} maxCommits={p.maxCommits ?? 20} truncated={truncated || inputs?.deploys?.truncated} />
  },
})
