import Link from "next/link"
import { Check } from "lucide-react"
import type { RepoScope } from "@bodash/core"
import { Button } from "@bodash/ui/components/button"
import { AddViewButton } from "@/components/add-view-button"
import { DismissButton } from "@/components/dismiss-button"
import { RemoveViewButton } from "@/components/remove-view-button"
import { ScopeChips } from "@/components/scope"
import { getDashboard } from "@/lib/gateway"

export interface TemplateRepo {
  id: string
  name: string
}

/**
 * Preview a suggested view or add it to the dashboard (all repositories;
 * narrow its repositories on the view page once added).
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
  instances: { id: string; scope?: RepoScope }[]
  dismissible?: boolean
}) {
  const single = instances.length === 1 ? instances[0]! : undefined
  const pinned = single ? (await getDashboard()).items.some((i) => i.viewId === single.id) : false
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-start gap-2">
      {!instances.length && (
        <AddViewButton templateId={templateId} />
      )}
      {instances.map((i) => (
        <Link key={i.id} href={`/views/${i.id}`} className="inline-flex items-center gap-1 rounded-md bg-success/10 px-2 py-1 text-xs text-success hover:underline" title="On the dashboard — open">
          <Check className="size-3" /> Added
          {i.scope && i.scope !== "*" && <ScopeChips scope={i.scope} repos={repos} className="border-0 p-0 text-success" />}
        </Link>
      ))}
      <Button asChild size="sm" variant="ghost">
        <Link href={`/views/${templateId}`}>Preview</Link>
      </Button>
      {single && <RemoveViewButton viewId={single.id} title={title} reAddable pinned={pinned} />}
      {dismissible && !instances.length && <DismissButton kind="views" id={templateId} />}
    </div>
  )
}
