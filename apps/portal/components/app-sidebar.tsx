import Link from "next/link"
import { FolderGit2, LayoutDashboard, Plus, Puzzle, Settings2 } from "lucide-react"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
} from "@bodash/ui/components/sidebar"
import { Logo } from "@bodash/ui/components/logo"
import { CollapsibleSidebarGroup } from "@/components/collapsible-sidebar-group"
import { NavItem } from "@/components/nav-item"
import { ThemeToggle } from "@/components/theme-toggle"
import { currentActor } from "@/lib/actor"
import { getAuthConfig, getUserStore, roleAtLeast } from "@/lib/auth"
import { SECTIONS } from "@/lib/sections"
import { getCatalog, getDiscovery, listViews, viewRequirements } from "@/lib/gateway"

export async function AppSidebar() {
  const [views, catalog, { discovery }] = await Promise.all([listViews(), getCatalog(), getDiscovery()])
  // Found in your repositories, supported, not connected yet.
  const toConnect = discovery.connectors.filter((c) => c.status === "available" && !c.dismissed).length
  const authOn = getAuthConfig().enabled
  const actor = await currentActor()
  const admin = !!actor && roleAtLeast(actor.role, "admin")
  const editable = !!actor && roleAtLeast(actor.role, "editor")
  const missing = (v: (typeof views)[number]) => viewRequirements(v, catalog).filter((r) => !r.connected).map((r) => r.connector.name)
  return (
    <Sidebar>
      <SidebarHeader>
        <div className="flex items-center justify-between gap-1 pr-0.5">
          <Link href="/" className="min-w-0 px-2 py-1.5">
            <Logo />
          </Link>
          <ThemeToggle />
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem href="/" icon={<LayoutDashboard />} label="Dashboard" exact />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <CollapsibleSidebarGroup label="Views">
          <SidebarMenu>
            {views.map((v) => {
              const needs = missing(v)
              return (
                <NavItem
                  key={v.id}
                  href={`/views/${v.id}`}
                  label={v.title}
                  badge={needs.length ? "sample" : undefined}
                  title={needs.length ? `Sample data until ${needs.join(", ")} ${needs.length === 1 ? "is" : "are"} connected` : undefined}
                />
              )
            })}
            <NavItem href="/views" icon={<Plus />} label={editable ? "Add a view" : "Browse views"} exact also={SECTIONS.views.map((t) => t.href)} muted />
          </SidebarMenu>
        </CollapsibleSidebarGroup>
        <CollapsibleSidebarGroup label="Workspace">
          <SidebarMenu>
            <NavItem href="/repositories" icon={<FolderGit2 />} label="Repositories" />
            <NavItem
              href="/integrations"
              icon={<Puzzle />}
              label="Integrations"
              also={SECTIONS.integrations.map((t) => t.href)}
              badge={toConnect ? `${toConnect} to connect` : undefined}
            />
            <NavItem href="/setup" icon={<Settings2 />} label="Setup" />
          </SidebarMenu>
        </CollapsibleSidebarGroup>
      </SidebarContent>
      <SidebarFooter className="border-t">
        {/* Tools for the AI agent and for admins: the catalog it reads, API tokens. */}
        {authOn && actor && (
          <p className="px-2 pt-1 text-xs text-muted-foreground" title={actor.kind === "break-glass" ? "Signed in with the instance password" : undefined}>
            <Link href="/account" className="font-medium text-foreground hover:underline">{actor.name}</Link> · {actor.role === "break-glass" ? "owner (instance password)" : actor.role}
          </p>
        )}
        <nav aria-label="More" className="flex flex-wrap gap-x-4 gap-y-1 px-2 py-1 text-xs text-muted-foreground">
          <Link href="/catalog" className="hover:text-foreground hover:underline">Catalog</Link>
          <Link href="/tokens" className="hover:text-foreground hover:underline">API tokens</Link>
          {admin && getUserStore() && <Link href="/users" className="hover:text-foreground hover:underline">Users</Link>}
          {admin && getUserStore() && <Link href="/settings/sign-in" className="hover:text-foreground hover:underline">Sign-in</Link>}
          {authOn && (
            <form action="/api/auth/logout" method="post">
              <button className="cursor-pointer hover:text-foreground hover:underline">Sign out</button>
            </form>
          )}
        </nav>
      </SidebarFooter>
    </Sidebar>
  )
}
