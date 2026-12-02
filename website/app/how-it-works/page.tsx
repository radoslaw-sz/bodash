import type { Metadata } from "next"

import { ArchitectureDiagram } from "@/components/architecture-diagram"
import { appUrl } from "@/lib/app-url"

export const metadata: Metadata = { title: "How it works" }

const steps = [
  {
    title: "Discovery",
    text: "The agent fetches the scan prompt from the Portal, reads the repository on your machine, and submits a ScanResult. Nothing is inferred on the server.",
  },
  {
    title: "Connections",
    text: "Proposed integrations become connectors. Credentials are entered in the Portal, never through the agent.",
  },
  {
    title: "Views",
    text: "A view is a list of widgets. Each widget names a block, a data source, and props. The dashboard pins short cards from those views.",
  },
]

export default function HowItWorksPage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-16">
      <p className="font-mono text-xs tracking-widest text-signal uppercase">
        How it works
      </p>
      <h1 className="mt-4 max-w-xl text-4xl leading-none font-medium tracking-tight">
        The site explains it. The app runs it.
      </h1>
      <div className="border-ink/15 mt-10 border p-4 sm:p-6">
        <ArchitectureDiagram />
      </div>
      <ol className="divide-ink/15 border-ink/15 mt-12 divide-y border-y">
        {steps.map((step, index) => (
          <li key={step.title} className="grid gap-3 py-8 md:grid-cols-12">
            <p className="font-mono text-sm text-signal md:col-span-2">
              {String(index + 1).padStart(2, "0")}
            </p>
            <div className="md:col-span-10">
              <h2 className="text-lg font-medium">{step.title}</h2>
              <p className="text-ink/75 mt-2 max-w-2xl text-sm leading-relaxed">
                {step.text}
              </p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-10 text-sm">
        <a href={appUrl} className="underline">
          Open the application
        </a>
        <span className="text-ink/60"> — {appUrl}</span>
      </p>
    </main>
  )
}
