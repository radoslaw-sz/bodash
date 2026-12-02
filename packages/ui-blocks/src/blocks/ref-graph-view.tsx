"use client"

import { useMemo, useState } from "react"

/** A commit as the graph needs it (the server passes only these fields). */
export interface GraphCommit {
  id: string
  sha: string
  message: string
  refs: string[]
  url?: string
}

/** A deployment as the graph needs it; `color` is a CSS colour for its status, chosen on the server. */
export interface GraphDeploy {
  id: string
  label: string
  project: string
  refs: string[]
  color?: string
}

export interface RefGraphViewProps {
  commits: GraphCommit[]
  deploys: GraphDeploy[]
  maxCommits: number
  truncated?: boolean
}

const KEY = /^[A-Z][A-Z0-9]+-\d+$/

interface Node {
  id: string
  col: 0 | 1 | 2
  label: string
  sub?: string
  color?: string
}

/**
 * Three columns: JIRA keys found in commit messages (refs), the commits, and
 * the deployments that shipped them (matched by commit SHA in the
 * deployment's refs); keys on a deployment link to it directly (dashed).
 * Hovering a node traces its links.
 */
export function RefGraphView({ commits, deploys, maxCommits, truncated }: RefGraphViewProps) {
  const [hover, setHover] = useState<string | null>(null)

  const graph = useMemo(() => {
    const edges: [string, string, boolean][] = []
    const keys = new Set<string>()
    const linkedCommits: GraphCommit[] = []
    for (const c of commits) {
      const k = c.refs.filter((r) => KEY.test(r))
      const d = deploys.filter((dp) => dp.refs.some((r) => r.length >= 7 && (c.sha.startsWith(r) || c.id.startsWith(r))))
      if (!k.length && !d.length) continue
      linkedCommits.push(c)
      if (linkedCommits.length > maxCommits) break
      for (const key of k) {
        keys.add(key)
        edges.push([`k:${key}`, `c:${c.sha}`, false])
      }
      for (const dp of d) edges.push([`c:${c.sha}`, `d:${dp.id}`, false])
    }
    const shownDeploys = new Set(edges.filter(([, b]) => b.startsWith("d:")).map(([, b]) => b))
    for (const dp of deploys) {
      const k = dp.refs.filter((r) => KEY.test(r))
      if (!k.length) continue
      for (const key of k) {
        keys.add(key)
        edges.push([`k:${key}`, `d:${dp.id}`, true])
      }
      shownDeploys.add(`d:${dp.id}`)
    }
    const nodes: Node[] = [
      ...[...keys].sort().map((k): Node => ({ id: `k:${k}`, col: 0, label: k })),
      ...linkedCommits.map((c): Node => ({ id: `c:${c.sha}`, col: 1, label: c.sha.slice(0, 7), sub: c.message.split("\n")[0]!.slice(0, 48) })),
      ...deploys
        .filter((d) => shownDeploys.has(`d:${d.id}`))
        .slice(0, 30)
        .map((d): Node => ({ id: `d:${d.id}`, col: 2, label: d.label, sub: d.project, color: d.color })),
    ]
    const ids = new Set(nodes.map((n) => n.id))
    return { nodes, edges: edges.filter(([a, b]) => ids.has(a) && ids.has(b)) }
  }, [commits, deploys, maxCommits])

  if (!graph.nodes.length) return <p className="text-sm text-muted-foreground">No JIRA keys or commit ↔ deployment links in this range.</p>

  const W = 960
  const ROW = 30
  const TOP = 34
  const cols = [0, 1, 2].map((c) => graph.nodes.filter((n) => n.col === c))
  const H = TOP + Math.max(...cols.map((c) => c.length)) * ROW + 10
  const X = [20, 340, 680]
  const pos = new Map<string, { x: number; y: number }>()
  cols.forEach((c, ci) => c.forEach((n, i) => pos.set(n.id, { x: X[ci]!, y: TOP + i * ROW + ROW / 2 })))
  const linked = (id: string) => !hover || id === hover || graph.edges.some(([a, b]) => (a === hover && b === id) || (b === hover && a === id))
  const titles = ["JIRA issues", "Commits", "Deployments"]

  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[640px]" role="img" aria-label="JIRA issues, commits and deployments">
        {titles.map((t, i) => (
          <text key={t} x={X[i]} y={16} className="fill-muted-foreground text-[11px] font-medium">
            {t} ({cols[i]!.length})
          </text>
        ))}
        {graph.edges.map(([a, b, direct], i) => {
          const p = pos.get(a)!
          const q = pos.get(b)!
          const on = !hover || a === hover || b === hover
          const x1 = p.x + (a.startsWith("k:") ? 110 : 270)
          return (
            <path
              key={i}
              d={`M${x1},${p.y} C${(x1 + q.x) / 2},${p.y} ${(x1 + q.x) / 2},${q.y} ${q.x - 6},${q.y}`}
              fill="none"
              stroke="var(--chart-1)"
              strokeOpacity={on ? 0.7 : 0.1}
              strokeWidth={on && hover ? 2 : 1.2}
              strokeDasharray={direct ? "4 3" : undefined}
            />
          )
        })}
        {graph.nodes.map((n) => {
          const p = pos.get(n.id)!
          return (
            <g key={n.id} transform={`translate(${p.x},${p.y})`} opacity={linked(n.id) ? 1 : 0.3} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)} className="cursor-default">
              <circle r={4} cx={-4} fill={n.color ?? (n.col === 0 ? "var(--chart-2)" : "var(--chart-1)")} />
              <text x={4} y={n.sub ? -1 : 4} className={n.col === 1 ? "fill-foreground font-mono text-[11px]" : "fill-foreground text-[11px] font-medium"}>
                {n.label}
              </text>
              {n.sub && (
                <text x={4} y={11} className="fill-muted-foreground text-[10px]">
                  {n.sub}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      <p className="mt-1 text-xs text-muted-foreground">
        Solid: key in a commit message → commit → its deployment (by SHA). Dashed: key found on the deployment itself. Hover a node to trace it.
        {truncated && " Some data was truncated."}
      </p>
    </div>
  )
}
