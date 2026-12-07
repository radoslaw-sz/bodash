import { SidebarTrigger } from "@bodash/ui/components/sidebar"
import { SectionTabs } from "@/components/section-tabs"
import type { Section } from "@/lib/sections"

/**
 * Title row of a page. `description` is for content (a view's own description),
 * not for instructions on how to use the page. `section` adds its tabs below.
 */
export function PageHeader({
  title,
  description,
  actions,
  section,
}: {
  title: string
  description?: string
  actions?: React.ReactNode
  section?: Section
}) {
  return (
    <div className="border-b">
      <header className="flex items-center gap-3 px-6 py-4">
        <SidebarTrigger className="-ml-2" />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold">{title}</h1>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap justify-end gap-2">{actions}</div>}
      </header>
      {section && <SectionTabs section={section} />}
    </div>
  )
}
