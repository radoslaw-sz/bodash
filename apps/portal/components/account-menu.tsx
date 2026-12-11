"use client"

import Link from "next/link"
import { useRef } from "react"
import { BookOpen, ChevronsUpDown, KeyRound, LogOut, ShieldCheck, UserRound, Users } from "lucide-react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@bodash/ui/components/dropdown-menu"
import { Initial } from "./initial"

/** The bottom of the sidebar: who you are, and everything that is not daily work behind one button. */
export function AccountMenu({ name, role, account, admin, signOut }: {
  name: string
  role?: string
  /** A personal account, with its own page. */
  account: boolean
  admin: boolean
  signOut: boolean
}) {
  const form = useRef<HTMLFormElement>(null)
  const item = (href: string, icon: React.ReactNode, label: string) => (
    <DropdownMenuItem asChild>
      <Link href={href}>{icon} {label}</Link>
    </DropdownMenuItem>
  )
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className="flex w-full cursor-pointer items-center gap-2 rounded-md p-2 text-left text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[state=open]:bg-sidebar-accent">
          <Initial name={name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{name}</span>
            {role && <span className="block truncate text-xs text-muted-foreground">{role}</span>}
          </span>
          <ChevronsUpDown className="size-4 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width)">
          {account && item("/account", <UserRound />, "Account")}
          {admin && item("/users", <Users />, "Users")}
          {admin && item("/settings/sign-in", <ShieldCheck />, "Single sign-on")}
          {item("/tokens", <KeyRound />, "API tokens")}
          {item("/catalog", <BookOpen />, "Catalog")}
          {signOut && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => form.current?.requestSubmit()}><LogOut /> Sign out</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {signOut && <form ref={form} action="/api/auth/logout" method="post" hidden />}
    </>
  )
}
