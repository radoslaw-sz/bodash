import Link from "next/link"
import { Check, Plus } from "lucide-react"
import type { RepoScope } from "@devportal/core"
import { Button } from "@devportal/ui/components/button"
import { addTemplateView } from "@/app/actions"
import { DismissButton } from "@/components/dismiss-button"
import { RemoveViewButton } from "@/components/remove-view-button"
import { ScopeChips } from "@/components/scope"

export interface TemplateRepo {
  id: string
  name: string
}

/**
 * Preview a suggested view and add it to the dashboard with a repository
 * scope: all repositories or one of them (pick several on the view page).
 */
export function TemplateActions({
  templateId,
  title,
  repos,
  instances,
  dismissible,
}: {
  templateId: string
  title: string
  repos: TemplateRepo[]
  instances: { id: string; scope?: RepoScope }[]
  dismissible?: boolean
}) {
  // Already on the dashboard for this context (all repositories, or every repo offered here) → nothing to add;
  // the scope can still be widened on the view page.
  const covers = (i: (typeof instances)[number], repoId?: string) =>
    !i.scope || i.scope === "*" || (repoId ? i.scope.includes(repoId) : repos.length > 0 && repos.every((r) => (i.scope as string[]).includes(r.id)))
  const covered = instances.length > 0 && (repos.length === 0 || instances.some((i) => covers(i)))
  const options = covered
    ? []
    : [{ value: "*", label: "All repositories" }, ...repos.filter((r) => !instances.some((i) => covers(i, r.id))).map((r) => ({ value: r.id, label: r.name }))]

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
      {dismissible && !instances.length && <DismissButton kind="views" id={templateId} />}
      {instances.map((i) => (
        <Link key={i.id} href={`/views/${i.id}`} className="inline-flex items-center gap-1 rounded-md bg-success/10 px-2 py-1 text-xs text-success hover:underline" title="On the dashboard — open">
          <Check className="size-3" />
          <ScopeChips scope={i.scope} repos={repos} className="border-0 p-0 text-success" />
        </Link>
      ))}
      {instances.length === 1 && <RemoveViewButton viewId={instances[0]!.id} title={title} reAddable />}
      <Button asChild size="sm" variant="ghost">
        <Link href={`/views/${templateId}`}>Preview</Link>
      </Button>
      {options.length > 0 && (
        <form action={addTemplateView} className="flex items-center gap-1.5">
          <input type="hidden" name="templateId" value={templateId} />
          {options.length === 1 ? (
            <input type="hidden" name="repos" value={options[0]!.value} />
          ) : (
            <select name="repos" aria-label="Repositories" className="h-8 max-w-44 rounded-md border bg-background px-2 text-sm">
              {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          )}
          <Button size="sm"><Plus data-icon="inline-start" /> Add to dashboard</Button>
        </form>
      )}
    </div>
  )
}
