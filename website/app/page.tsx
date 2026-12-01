import Link from "next/link"

import { appUrl } from "@/lib/app-url"

const points = [
  {
    label: "01",
    title: "Scan a repository",
    text: "An agent reads the repo locally and reports what it connects to. The Portal never calls a model.",
  },
  {
    label: "02",
    title: "Connect the accounts",
    text: "Keys stay in a form in the app. One GitHub or Vercel account serves every repository.",
  },
  {
    label: "03",
    title: "Compose the dashboard",
    text: "Views are JSON: widgets, sources, and blocks. The agent edits that, not the page.",
  },
]

export default function HomePage() {
  return (
    <main>
      <section className="mx-auto max-w-5xl px-6 pt-16 pb-12">
        <p className="font-mono text-xs tracking-widest text-signal uppercase">
          Public site · mock
        </p>
        <h1 className="mt-4 max-w-2xl text-5xl leading-none font-medium tracking-tight">
          A dashboard your agent can configure.
        </h1>
        <p className="text-ink/80 mt-6 max-w-xl text-lg leading-snug">
          BoDash is the gateway. Claude Code scans the repo, you add keys, and
          the views show up on the dashboard. This page is only the website.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <a href={appUrl} className="bg-ink text-paper px-4 py-2 text-sm">
            Open the app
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
