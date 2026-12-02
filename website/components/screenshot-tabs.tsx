"use client"

import Image from "next/image"
import { useState } from "react"

const shots = [
  { id: "dashboard", label: "Dashboard", src: "/screenshots/dashboard.png", alt: "Dashboard with pinned cards for pull requests, commits, CI and deployments" },
  { id: "view", label: "A view", src: "/screenshots/view-ci-health.png", alt: "CI health view with a runs-per-day chart" },
  { id: "review", label: "Review queue", src: "/screenshots/view-review-queue.png", alt: "Review queue with pull request tables" },
  { id: "catalog", label: "Catalog", src: "/screenshots/catalog.png", alt: "Catalog of blocks the agent can use" },
]

/** A browser window with tabs over real screenshots of the demo. */
export function ScreenshotTabs() {
  const [active, setActive] = useState(0)
  return (
    <div>
      <div role="tablist" className="mb-3 flex flex-wrap gap-2 font-mono text-xs">
        {shots.map((shot, i) => (
          <button
            key={shot.id}
            role="tab"
            aria-selected={i === active}
            onClick={() => setActive(i)}
            className={`border px-3 py-1.5 transition-colors ${
              i === active ? "bg-ink text-paper border-ink" : "border-ink/30 hover:border-ink"
            }`}
          >
            {shot.label}
          </button>
        ))}
      </div>
      <div className="border-ink/30 bg-paper overflow-hidden border shadow-[6px_6px_0_0_rgba(20,24,31,0.12)]">
        <div className="border-ink/15 flex items-center gap-2 border-b px-3 py-2">
          <span className="bg-ink/20 size-2.5 rounded-full" />
          <span className="bg-ink/20 size-2.5 rounded-full" />
          <span className="bg-ink/20 size-2.5 rounded-full" />
          <span className="text-ink/50 ml-3 font-mono text-xs">localhost:3000</span>
        </div>
        <div className="relative aspect-[16/10]">
          {shots.map((shot, i) => (
            <Image
              key={shot.id}
              src={shot.src}
              alt={shot.alt}
              fill
              sizes="(min-width: 1024px) 960px, 100vw"
              priority={i === 0}
              className={`object-cover object-top transition-opacity duration-500 motion-reduce:transition-none ${
                i === active ? "opacity-100" : "opacity-0"
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
