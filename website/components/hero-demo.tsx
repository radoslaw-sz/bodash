const rows = [
  { author: "anna.k", prs: 3, width: "w-4/5" },
  { author: "marek.w", prs: 2, width: "w-3/5" },
  { author: "tomasz.p", prs: 1, width: "w-2/5" },
]

/**
 * The product in one loop: a prompt is typed, the agent calls a tool, the view
 * appears. Illustration only (markup, not the real Portal); animation is CSS,
 * and without motion the final frame is shown.
 */
export function HeroDemo() {
  return (
    <div className="hd grid gap-4" aria-label="Animated example: a prompt to the agent becomes a view" role="img">
      <div className="bg-ink text-paper border-ink font-mono text-xs leading-relaxed shadow-[6px_6px_0_0_rgba(196,80,26,0.35)]">
        <div className="border-paper/15 flex items-center gap-2 border-b px-3 py-2">
          <span className="bg-paper/25 size-2 rounded-full" />
          <span className="bg-paper/25 size-2 rounded-full" />
          <span className="bg-paper/25 size-2 rounded-full" />
          <span className="text-paper/50 ml-2">claude</span>
        </div>
        <div className="space-y-1.5 p-4">
          <p>
            <span className="text-signal">&gt; </span>
            <span className="hd-type" style={{ ["--chars" as string]: "37ch" }}>
              Open PRs older than 3 days, by author
            </span>
          </p>
          <p className="hd-a text-paper/60">● bodash · get_resource_data github/pull-requests</p>
          <p className="hd-b text-paper/60">● bodash · create_view open-prs-by-author</p>
          <p className="hd-c text-emerald-300">✓ View saved: localhost:3000/views/open-prs-by-author</p>
        </div>
      </div>
      <div className="hd-d border-ink/30 bg-paper border shadow-[6px_6px_0_0_rgba(20,24,31,0.12)]">
        <div className="border-ink/15 text-ink/50 flex items-center gap-2 border-b px-3 py-2 font-mono text-xs">
          <span className="bg-ink/20 size-2 rounded-full" />
          <span className="bg-ink/20 size-2 rounded-full" />
          <span className="bg-ink/20 size-2 rounded-full" />
          <span className="ml-2">localhost:3000/views/open-prs-by-author</span>
        </div>
        <div className="p-4">
          <p className="text-sm font-medium">Open PRs older than 3 days</p>
          <p className="text-ink/50 mb-3 font-mono text-[11px]">updated just now · acme/storefront</p>
          <ul className="space-y-2.5">
            {rows.map((row) => (
              <li key={row.author} className="flex items-center gap-3 text-xs">
                <span className="w-16 shrink-0 font-mono">{row.author}</span>
                <span className="bg-ink/10 h-3 flex-1">
                  <span className={`hd-bar bg-signal block h-3 ${row.width}`} />
                </span>
                <span className="hd-e w-4 text-right font-mono">{row.prs}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
