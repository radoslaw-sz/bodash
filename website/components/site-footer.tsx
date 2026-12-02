import Link from "next/link"

export const repoUrl = "https://github.com/radoslaw-sz/bodash"

export function SiteFooter() {
  return (
    <footer className="border-ink/15 mt-auto border-t">
      <div className="text-ink/60 mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 py-6 font-mono text-xs">
        <p>BoDash · open core, Apache 2.0</p>
        <nav className="flex gap-5">
          <Link href="/docs" className="hover:text-ink">Docs</Link>
          <Link href="/telemetry" className="hover:text-ink">Telemetry</Link>
          <a href={repoUrl} className="hover:text-ink">GitHub</a>
        </nav>
      </div>
    </footer>
  )
}
