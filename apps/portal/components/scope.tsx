import { FolderGit2 } from "lucide-react"
import type { RepoScope, Repository } from "@devportal/core"
import { Button } from "@devportal/ui/components/button"
import { cn } from "@devportal/ui/lib/utils"
import { RepoMark, RepoSources } from "@/components/repo-identity"

type RepoRef = Pick<Repository, "id" | "name">

/** "all repositories" or the named repositories of a scope. */
export function ScopeChips({ scope, repos, className }: { scope: RepoScope | undefined; repos: RepoRef[]; className?: string }) {
  if (!scope || scope === "*")
    return (
      <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium text-muted-foreground", className)}>
        <FolderGit2 className="size-3" /> all repositories
      </span>
    )
  return <RepoSources repos={scope.map((id) => repos.find((r) => r.id === id) ?? { id, name: id })} />
}

/**
 * Checkbox picker for a repository scope, posted as `repos` fields ("*" = all).
 * Pure form fields — the caller supplies the <form> (server action or GET).
 */
export function ScopeFields({ repos, scope, compact }: { repos: RepoRef[]; scope: RepoScope | undefined; compact?: boolean }) {
  const all = !scope || scope === "*"
  return (
    <fieldset className={cn("flex flex-wrap items-center gap-1.5", compact && "text-xs")}>
      <legend className="sr-only">Repositories</legend>
      <label className="flex cursor-pointer items-center gap-1.5 rounded-md border bg-card px-2 py-1 has-checked:border-foreground/40 has-checked:bg-muted">
        <input type="checkbox" name="repos" value="*" defaultChecked={all} className="accent-foreground" />
        All
      </label>
      {repos.map((r) => (
        <label key={r.id} className="flex cursor-pointer items-center gap-1.5 rounded-md border bg-card px-2 py-1 has-checked:border-foreground/40 has-checked:bg-muted">
          <input type="checkbox" name="repos" value={r.id} defaultChecked={!all && scope.includes(r.id)} className="accent-foreground" />
          <RepoMark repoId={r.id} name={r.name} size="sm" />
          {r.name}
        </label>
      ))}
    </fieldset>
  )
}

/** Scope editor row: picker + submit. "All" wins when checked together with repositories. */
export function ScopeForm({
  repos,
  scope,
  action,
  method,
  hidden,
  submitLabel = "Apply",
}: {
  repos: RepoRef[]
  scope: RepoScope | undefined
  action?: (formData: FormData) => Promise<void>
  method?: "get"
  hidden?: Record<string, string>
  submitLabel?: string
}) {
  if (!repos.length) return null
  return (
    <form action={action} method={method} className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-sm">
      <span className="text-xs font-medium text-muted-foreground uppercase">Repositories</span>
      {Object.entries(hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <ScopeFields repos={repos} scope={scope} />
      <Button size="sm" variant="outline">{submitLabel}</Button>
      <span className="text-xs text-muted-foreground">Widgets with their own repositories keep them.</span>
    </form>
  )
}
