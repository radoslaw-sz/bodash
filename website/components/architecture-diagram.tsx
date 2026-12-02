function Node({ x, y, w = 150, title, sub, accent }: { x: number; y: number; w?: number; title: string; sub: string; accent?: boolean }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={64} className={accent ? "fill-ink" : "fill-paper"} stroke="currentColor" strokeWidth={1.5} />
      <text x={x + w / 2} y={y + 28} textAnchor="middle" className={`text-[13px] font-medium ${accent ? "fill-paper" : "fill-ink"}`}>{title}</text>
      <text x={x + w / 2} y={y + 46} textAnchor="middle" className={`font-mono text-[10px] ${accent ? "fill-paper/70" : "fill-ink/60"}`}>{sub}</text>
    </g>
  )
}

function Link({ d, label, lx, ly }: { d: string; label: string; lx: number; ly: number }) {
  return (
    <g>
      <path d={d} fill="none" stroke="#c4501a" strokeWidth={1.8} className="flow" markerEnd="url(#arrow)" />
      <text x={lx} y={ly} textAnchor="middle" className="fill-ink/60 font-mono text-[10px]">{label}</text>
    </g>
  )
}

/** Agent ↔ MCP ↔ Portal ↔ providers, and the browser. Static SVG; dashes move via CSS. */
export function ArchitectureDiagram() {
  return (
    <svg viewBox="0 0 760 300" role="img" aria-label="You talk to the agent. The agent calls the Portal over MCP. The Portal reads provider APIs and serves the dashboard to the browser." className="text-ink w-full">
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 L10 5 L0 10 z" fill="#c4501a" />
        </marker>
      </defs>
      <rect x="250" y="20" width="330" height="262" fill="none" stroke="currentColor" strokeDasharray="2 4" strokeOpacity={0.4} />
      <text x="262" y="40" className="fill-ink/50 font-mono text-[10px]">YOUR INFRASTRUCTURE</text>

      <Node x={20} y={60} title="You + Claude Code" sub="any MCP client" />
      <Node x={300} y={60} w={230} title="BoDash Portal" sub="validates · caches · renders" accent />
      <Node x={300} y={200} w={230} title="Credentials" sub="AES-256-GCM, never to the agent" />
      <Node x={590} y={60} w={150} title="GitHub · Vercel" sub="read-only APIs" />
      <Node x={590} y={200} w={150} title="Browser" sub="dashboard for the team" />

      <Link d="M172 92 L296 92" label="MCP (stdio)" lx={234} ly={82} />
      <Link d="M532 92 L586 92" label="HTTPS" lx={559} ly={82} />
      <Link d="M415 126 L415 196" label="" lx={0} ly={0} />
      <Link d="M532 112 C 560 112 560 232 586 232" label="" lx={0} ly={0} />
      <text x={20} y={168} className="fill-ink/60 text-[11px]">
        <tspan x={20}>The model lives here, not</tspan>
        <tspan x={20} dy={15}>in the Portal. Tokens are</tspan>
        <tspan x={20} dy={15}>typed into Portal forms.</tspan>
      </text>
    </svg>
  )
}
