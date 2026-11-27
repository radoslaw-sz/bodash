import { Separator } from "@devportal/ui/components/separator"
import { SidebarTrigger } from "@devportal/ui/components/sidebar"

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <header className="flex items-start gap-3 border-b px-6 py-4">
      <SidebarTrigger className="-ml-2 mt-0.5" />
      <Separator orientation="vertical" className="mt-1.5 h-5" />
      <div className="min-w-0 flex-1">
        <h1 className="text-lg font-semibold">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
    </header>
  )
}
