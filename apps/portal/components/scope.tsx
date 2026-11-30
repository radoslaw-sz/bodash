import { FolderGit2 } from "lucide-react"
import type { RepoScope, Repository } from "@bodash/core"
import { cn } from "@bodash/ui/lib/utils"
import { RepoSources } from "@/components/repo-identity"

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
