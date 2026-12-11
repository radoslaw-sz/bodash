import Link from "next/link"

import { ComparisonTable } from "@/components/comparison-table"
import { CopyCommand } from "@/components/copy-command"
import { HeroDemo } from "@/components/hero-demo"
import { Reveal } from "@/components/reveal"
import { ScreenshotTabs } from "@/components/screenshot-tabs"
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


const team = [
  { title: "Roles", text: "Viewer, editor, admin and owner. People's API tokens never do more than their role, and views say who made them." },
  { title: "Invitation links", text: "Send a one-time link; no mail server needed. The instance password stays as a way back in." },
  { title: "Sign in with GitHub", text: "BoDash creates the GitHub App for you. Members of your organisation sign in, teams can set roles, and leaving ends access." },
]

const features = [
  { title: "Agent-led discovery", text: "The agent scans your repo, reports live progress and proposes integrations. The Portal validates the result; it never infers.", icon: "M4 4h16v12H4zM8 20h8M12 16v4" },
  { title: "Views are recipes", text: "Source, date range and a server-side transform. Nothing is stored but the recipe, so every view is current when opened.", icon: "M4 6h16M4 12h10M4 18h6" },
  { title: "Transforms on the server", text: "where, groupBy with time buckets, aggregate, sort, limit. Charts only draw; counting happens next to the data.", icon: "M4 20V10M10 20V4M16 20v-8M22 20H2" },
  { title: "Sandbox blocks", text: "When no block fits, the agent writes one. It runs in an isolated iframe with no network, versioned on the server, and can be promoted to the catalog.", icon: "M8 4H4v4M16 4h4v4M8 20H4v-4M16 20h4v-4M9 9h6v6H9z" },
  { title: "Cards for the team", text: "Pin short versions of views to a drag-and-resize dashboard. Looking at it needs no agent.", icon: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z" },
  { title: "Your keys, your servers", text: "Read-only connectors, credentials encrypted in Postgres, scoped API tokens, an SSRF-safe outbound client.", icon: "M6 11V8a6 6 0 0 1 12 0v3M5 11h14v10H5z" },
]

export default function HomePage() {
  return (
    <main>
      <section className="mx-auto grid max-w-5xl items-center gap-12 px-6 pt-16 pb-14 lg:grid-cols-2">
        <div>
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
        </div>
        <HeroDemo />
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
      <section className="border-ink/15 border-t">
        <div className="mx-auto max-w-5xl px-6 py-16">
          <Reveal>
            <p className="font-mono text-xs tracking-widest text-signal uppercase">The product</p>
            <h2 className="mt-3 max-w-xl text-3xl leading-tight font-medium tracking-tight">
              What the agent builds, your team keeps.
            </h2>
            <p className="text-ink/75 mt-3 max-w-xl text-sm leading-relaxed">
              Screenshots of the public demo (sample data for a fictional shop).
            </p>
          </Reveal>
          <Reveal className="mt-8" delay={100}>
            <ScreenshotTabs />
          </Reveal>
        </div>
      </section>
      <section className="border-ink/15 border-t">
        <div className="mx-auto max-w-5xl px-6 py-16">
          <Reveal>
            <p className="font-mono text-xs tracking-widest text-signal uppercase">Features</p>
            <h2 className="mt-3 text-3xl leading-tight font-medium tracking-tight">Small surface, sharp edges.</h2>
          </Reveal>
          <ul className="mt-10 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f, i) => (
              <li key={f.title}>
                <Reveal delay={(i % 3) * 90}>
                  <svg viewBox="0 0 24 24" aria-hidden="true" className="text-signal size-7" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="square">
                    <path d={f.icon} />
                  </svg>
                  <h3 className="mt-4 font-medium">{f.title}</h3>
                  <p className="text-ink/75 mt-2 text-sm leading-relaxed">{f.text}</p>
                </Reveal>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="border-ink/15 border-t">
        <div className="mx-auto max-w-5xl px-6 py-16">
          <Reveal>
            <p className="font-mono text-xs tracking-widest text-signal uppercase">For the team</p>
            <h2 className="mt-3 max-w-xl text-3xl leading-tight font-medium tracking-tight">Everyone signs in as themselves.</h2>
          </Reveal>
          <ul className="mt-10 grid gap-x-8 gap-y-10 md:grid-cols-3">
            {team.map((t, i) => (
              <li key={t.title}>
                <Reveal delay={i * 90}>
                  <h3 className="font-medium">{t.title}</h3>
                  <p className="text-ink/75 mt-2 text-sm leading-relaxed">{t.text}</p>
                </Reveal>
              </li>
            ))}
          </ul>
          <Link href="/docs/team" className="mt-8 inline-block text-sm underline">
            Users and sign-in
          </Link>
        </div>
      </section>
      <section className="border-ink/15 border-t">
        <div className="mx-auto max-w-5xl px-6 py-16">
          <Reveal>
            <p className="font-mono text-xs tracking-widest text-signal uppercase">Comparison</p>
            <h2 className="mt-3 max-w-xl text-3xl leading-tight font-medium tracking-tight">
              A portal without the platform project.
            </h2>
          </Reveal>
          <Reveal className="mt-8" delay={100}>
            <ComparisonTable />
          </Reveal>
          <p className="text-ink/60 mt-5 max-w-2xl text-xs leading-relaxed">
            Typical usage, not a feature audit; check each product for current details. Choose another tool when you need
            a large service catalog with ownership and scorecards (Backstage, Port, Cortex, OpsLevel) or metrics and log
            observability (Grafana). BoDash does not replace them, and some teams run both.
          </p>
        </div>
      </section>
      <section className="bg-ink text-paper">
        <div className="mx-auto flex max-w-5xl flex-col items-start gap-6 px-6 py-16">
          <h2 className="max-w-xl text-3xl leading-tight font-medium tracking-tight">
            One command, one container, one conversation.
          </h2>
          <div className="[&_button]:bg-paper [&_button]:text-ink [&_button_span:first-child]:text-signal">
            <CopyCommand command="npx @bodash-app/cli new" />
          </div>
          <Link href="/docs/quickstart" className="text-paper/80 hover:text-paper text-sm underline">
            Read the quickstart
          </Link>
        </div>
      </section>
    </main>
  )
}
