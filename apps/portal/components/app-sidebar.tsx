import Link from "next/link"
import { Blocks, FolderGit2, LayoutDashboard, LayoutGrid, LayoutTemplate, Plug, Puzzle, Settings2, Shapes } from "lucide-react"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
} from "@bodash/ui/components/sidebar"
import { Logo } from "@bodash/ui/components/logo"
import { NavItem } from "@/components/nav-item"
import { ThemeToggle } from "@/components/theme-toggle"
import { getCatalog, listViews, viewRequirements } from "@/lib/gateway"

export async function AppSidebar() {
  const [views, catalog] = await Promise.all([listViews(), getCatalog()])
  const missing = (v: (typeof views)[number]) => viewRequirements(v, catalog).filter((r) => !r.connected).map((r) => r.connector.name)
  return (
    <Sidebar>
      <SidebarHeader>
        <div className="flex items-center justify-between gap-1 pr-0.5">
          <Link href="/" className="min-w-0 px-2 py-1.5">
            <Logo tagline="AI-configured dashboard" />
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
        <SidebarGroup>
          <SidebarGroupLabel>Views</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {views.map((v) => {
                const needs = missing(v)
                return <NavItem key={v.id} href={`/views/${v.id}`} label={v.title} hint={needs.length ? `Needs ${needs.join(", ")} — sample data` : undefined} />
              })}
              {!views.length && (
                <p className="px-2 text-xs text-muted-foreground">
                  Empty — <Link className="underline" href="/views">add a suggested view</Link>
                </p>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Configuration</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem href="/setup" icon={<Settings2 />} label="Setup" />
              <NavItem href="/repositories" icon={<FolderGit2 />} label="Repositories" />
              <NavItem href="/integrations" icon={<Puzzle />} label="Integrations" />
              <NavItem href="/views" icon={<LayoutGrid />} label="Manage views" exact />
              <NavItem href="/connectors" icon={<Plug />} label="Connections" />
              <NavItem href="/catalog" icon={<Blocks />} label="Catalog" />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {/* Everything the Portal can offer — not only what is connected or suggested for your repositories. */}
        <SidebarGroup>
          <SidebarGroupLabel>Templates</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem href="/templates/integrations" icon={<Shapes />} label="Browse integrations" />
              <NavItem href="/templates/views" icon={<LayoutTemplate />} label="Browse views" />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <p className="px-2 text-xs text-muted-foreground">
          Configure from any MCP client — server <code>bodash</code>
        </p>
      </SidebarFooter>
    </Sidebar>
  )
}
