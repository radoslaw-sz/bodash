import Link from "next/link"

import { appUrl } from "@/lib/app-url"

const points = [
  {
    label: "01",
    title: "Connect your agent",
    text: "Install BoDash with one command and add it to Claude Code. The agent scans your repo and proposes integrations. BoDash itself never calls a model.",
  },
  {
    label: "02",
    title: "Ask for a view",
    text: "\"Open PRs older than 3 days, by author.\" The view appears in your browser in seconds, with no deploy.",
  },
  {
    label: "03",
    title: "Keep it on the dashboard",
    text: "A view stores a recipe, not data, so it is always current. Pin cards for the whole team. Keys stay on your server.",
  },
]

export default function HomePage() {
  return (
    <main>
      <section className="mx-auto max-w-5xl px-6 pt-16 pb-12">
        <p className="font-mono text-xs tracking-widest text-signal uppercase">
          Self-hosted · bring your own agent
        </p>
        <h1 className="mt-4 max-w-2xl text-5xl leading-none font-medium tracking-tight">
          A dashboard your agent can configure.
        </h1>
        <p className="text-ink/80 mt-6 max-w-xl text-lg leading-snug">
          Answers from your coding agent vanish in the terminal. BoDash keeps them:
          live views of your repos, CI and deployments that your team can open
          any time. Read-only, self-hosted, no YAML catalog.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/docs/quickstart" className="bg-ink text-paper px-4 py-2 text-sm">
            Get started
          </Link>
          <a
            href={appUrl}
            className="border-ink/30 hover:border-ink border px-4 py-2 text-sm"
          >
            Live demo
          </a>
          <Link
            href="/how-it-works"
            className="border-ink/30 hover:border-ink border px-4 py-2 text-sm"
          >
            How it works
          </Link>
        </div>
      </section>
      <section className="border-ink/15 border-t">
        <ul className="mx-auto grid max-w-5xl md:grid-cols-3">
          {points.map((point) => (
            <li
              key={point.label}
              className="border-ink/15 px-6 py-8 md:border-l md:first:border-l-0"
            >
              <p className="font-mono text-xs text-signal">{point.label}</p>
              <h2 className="mt-3 text-lg font-medium">{point.title}</h2>
              <p className="text-ink/75 mt-2 text-sm leading-relaxed">
                {point.text}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}
