"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { SECTIONS, type Section } from "@/lib/sections"

/** The tabs of a section (`lib/sections.ts`), under the page header. */
export function SectionTabs({ section }: { section: Section }) {
  const pathname = usePathname()
  return (
    <nav aria-label="Section" className="flex gap-6 px-6">
      {SECTIONS[section].map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={pathname === t.href ? "page" : undefined}
          className="-mb-px border-b-2 border-transparent py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:border-foreground aria-[current=page]:text-foreground"
        >
          {t.label}
        </Link>
      ))}
    </nav>
  )
}
