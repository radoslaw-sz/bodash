import Link from "next/link"

import { docsNav } from "@/lib/docs-nav"

export default function DocsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-10 px-6 py-12 md:grid-cols-[12rem_1fr]">
      <nav aria-label="Docs" className="text-sm md:sticky md:top-8 md:self-start">
        <ul className="flex flex-wrap gap-x-4 gap-y-2 md:flex-col md:gap-y-2.5">
          {docsNav.map((item) => (
            <li key={item.href}>
              <Link href={item.href} className="hover:underline">{item.title}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <main className="min-w-0 pb-12">{children}</main>
    </div>
  )
}
