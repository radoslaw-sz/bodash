import Link from "next/link"
import { Blocks, LayoutDashboard, Plug, ScanSearch } from "lucide-react"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@devportal/ui/components/sidebar"
import { Logo } from "@devportal/ui/components/logo"
import { listViews } from "@/lib/gateway"

export async function AppSidebar() {
  const views = await listViews()
  return (
    <Sidebar>
      <SidebarHeader>
        <Link href="/" className="px-2 py-1.5">
          <Logo tagline="AI-configured dashboard" />
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Portal</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem href="/" icon={<LayoutDashboard />} label="Overview" />
              <NavItem href="/onboarding" icon={<ScanSearch />} label="Onboarding" />
              <NavItem href="/connectors" icon={<Plug />} label="Connectors" />
              <NavItem href="/catalog" icon={<Blocks />} label="Catalog" />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Views</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {views.map((v) => (
                <NavItem key={v.id} href={`/views/${v.id}`} label={v.title} />
              ))}
              {!views.length && <p className="px-2 text-xs text-muted-foreground">No views yet</p>}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <p className="px-2 text-xs text-muted-foreground">
          Configure via Claude Code — MCP server <code>devportal</code>
        </p>
      </SidebarFooter>
    </Sidebar>
  )
}

function NavItem({ href, icon, label }: { href: string; icon?: React.ReactNode; label: string }) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild>
        <Link href={href}>
          {icon}
          <span>{label}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
