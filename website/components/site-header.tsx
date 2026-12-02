import Link from "next/link"

import { LogoMark } from "@/components/logo"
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
