import Link from "next/link"
import { Check } from "lucide-react"
import type { Scope } from "@bodash/core"
import { Button } from "@bodash/ui/components/button"
import { AddViewDialog } from "@/components/add-view-dialog"
import { DismissButton } from "@/components/dismiss-button"
import { RemoveViewButton } from "@/components/remove-view-button"
import { ScopeChips } from "@/components/scope"
import { canEdit } from "@/lib/permissions"
import { addViewOptions, getDashboard } from "@/lib/gateway"

export interface TemplateRepo {
  id: string
  name: string
}

/**
 * Preview a suggested view or add it: "Add to dashboard" opens a dialog to pick
 * repositories and cards. Once added, "Add again…" adds it for another set of repositories.
 */
export async function TemplateActions({
  templateId,
  title,
  repos,
  instances,
  dismissible,
}: {
  templateId: string
  title: string
  /** Only for naming the repositories of views already on the dashboard. */
  repos: TemplateRepo[]
  instances: { id: string; scope?: Scope }[]
  dismissible?: boolean
}) {
  const editable = await canEdit()
  const single = instances.length === 1 ? instances[0]! : undefined
  const [pinned, options] = await Promise.all([
    single ? getDashboard().then((d) => d.items.some((i) => i.viewId === single.id)) : false,
    addViewOptions(templateId),
  ])
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-start gap-2">
      {editable && options && (
        <AddViewDialog templateId={templateId} title={title} dimensions={options.dimensions} cards={options.cards} instances={instances} />
      )}
      {instances.map((i) => (
        <Link key={i.id} href={`/views/${i.id}`} className="inline-flex items-center gap-1 rounded-md bg-success/10 px-2 py-1 text-xs text-success hover:underline" title="On the dashboard — open">
          <Check className="size-3" /> Added
          {i.scope?.repo && i.scope.repo !== "*" && <ScopeChips scope={i.scope.repo} repos={repos} className="border-0 p-0 text-success" />}
        </Link>
      ))}
      <Button asChild size="sm" variant="ghost">
        <Link href={`/views/${templateId}`}>Preview</Link>
      </Button>
      {editable && single && <RemoveViewButton viewId={single.id} title={title} reAddable pinned={pinned} />}
      {editable && dismissible && !instances.length && <DismissButton kind="views" id={templateId} />}
    </div>
  )
}
