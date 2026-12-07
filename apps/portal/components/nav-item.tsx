"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { SidebarMenuButton, SidebarMenuItem } from "@bodash/ui/components/sidebar"

/**
 * One sidebar link. Active on its own path and below it, or on one of `also`
 * (the other pages of its section, matched exactly). `badge` is a short visible word on the right
 * (e.g. "sample"), `title` explains it.
 */
export function NavItem({
  href,
  icon,
  label,
  exact,
  also,
  badge,
  title,
  muted,
}: {
  href: string
  icon?: React.ReactNode
  label: string
  exact?: boolean
  also?: readonly string[]
  badge?: string
  title?: string
  muted?: boolean
}) {
  const pathname = usePathname()
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`)
  const active = (href === "/" || exact ? pathname === href : under(href)) || !!also?.includes(pathname)
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active} title={title}>
        <Link href={href} className={muted ? "text-muted-foreground" : undefined}>
          {icon}
          <span className="truncate">{label}</span>
          {badge && <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground">{badge}</span>}
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
