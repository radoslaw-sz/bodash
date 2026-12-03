import Link from "next/link"

import { ThemeToggle } from "@/components/theme-toggle"
import { LogoMark } from "@/components/logo"
import { repoUrl } from "@/components/site-footer"
import { appUrl } from "@/lib/app-url"

const links = [
  { href: "/", label: "Home" },
  { href: "/how-it-works", label: "How it works" },
  { href: "/docs", label: "Docs" },
]

export function SiteHeader() {
  return (
    <header className="border-ink/15 border-b">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 py-4">
        <Link href="/" className="flex items-center gap-2 font-mono text-sm tracking-wide">
          <LogoMark />
          BoDash
        </Link>
        <nav className="flex items-center gap-4 text-sm sm:gap-5">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={`hover:underline ${link.href === "/" ? "hidden sm:inline" : "whitespace-nowrap"}`}
            >
              {link.label}
            </Link>
          ))}
          <a
            href={repoUrl}
            aria-label="BoDash on GitHub"
            title="GitHub"
            className="hover:opacity-70"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
              <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.76 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.18 1.83 1.18 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
            </svg>
          </a>
          <ThemeToggle />
          <a
            href={appUrl}
            className="bg-ink text-paper px-3 py-1.5 whitespace-nowrap"
          >
            Open the app
          </a>
        </nav>
      </div>
    </header>
  )
}
