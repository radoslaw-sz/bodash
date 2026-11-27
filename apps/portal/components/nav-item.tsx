"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { SidebarMenuButton, SidebarMenuItem } from "@devportal/ui/components/sidebar"

export function NavItem({ href, icon, label, exact, hint }: { href: string; icon?: React.ReactNode; label: string; exact?: boolean; hint?: string }) {
  const pathname = usePathname()
  const active = href === "/" || exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active}>
        <Link href={href}>
          {icon}
          <span>{label}</span>
          {hint && <span title={hint} aria-label={hint} className="ml-auto size-1.5 shrink-0 rounded-full bg-warning" />}
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
