"use client"

import { useMemo, useState } from "react"
import { Search } from "lucide-react"
import { Input } from "@bodash/ui/components/input"
import { RepoMark } from "@/components/repo-identity"

export type RepoRef = { id: string; name: string; /** Optional note on the right, e.g. "GitHub found". */ hint?: string }

/**
 * Controlled checklist of one scope dimension's values (repositories by
 * default): "All …" on top (checks every one and keeps future ones), then each
 * value; a search box filters the list. Used by the view's scope picker and
 * the "Add to dashboard" dialog.
 */
export function RepoChecklist({
  repos,
  picked,
  onChange,
  className,
  allLabel = "All repositories",
  repoMarks = true,
  noun = "repositories",
}: {
  repos: RepoRef[]
  picked: Set<string>
  onChange: (next: Set<string>) => void
  className?: string
  allLabel?: string
  /** Show repository avatars (only for the repo dimension). */
  repoMarks?: boolean
  noun?: string
}) {
  const [query, setQuery] = useState("")
  const all = picked.size === repos.length
  const some = picked.size > 0 && !all
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? repos.filter((r) => r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q)) : repos
  }, [repos, query])

  const toggleAll = () => onChange(new Set(all ? [] : repos.map((r) => r.id)))
  const toggle = (id: string) => {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onChange(next)
  }

  return (
    <div className={className}>
      <div className="relative border-b px-3 py-2">
        <Search className="pointer-events-none absolute top-1/2 left-5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${noun}…`} className="h-8 pl-7 text-sm" aria-label={`Search ${noun}`} />
      </div>
      <ul className="max-h-72 overflow-y-auto py-1" role="list">
        {!query.trim() && (
          <li className="mb-1 border-b pb-1">
            <Row checked={all} indeterminate={some} onToggle={toggleAll}>
              <span className="font-medium">{allLabel}</span>
              <span className="ml-auto text-xs text-muted-foreground">incl. ones added later</span>
            </Row>
          </li>
        )}
        {shown.map((r) => (
          <li key={r.id}>
            <Row checked={picked.has(r.id)} onToggle={() => toggle(r.id)}>
              {repoMarks && <RepoMark repoId={r.id} name={r.name} size="sm" />}
              <span className="truncate">{r.name}</span>
              {r.hint && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{r.hint}</span>}
            </Row>
          </li>
        ))}
        {!shown.length && <li className="px-3 py-2 text-sm text-muted-foreground">Nothing matches “{query}”.</li>}
      </ul>
    </div>
  )
}

export function Row({ checked, indeterminate, onToggle, children }: { checked: boolean; indeterminate?: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm hover:bg-muted/50">
      <input
        type="checkbox"
        checked={checked}
        ref={(el) => {
          if (el) el.indeterminate = !!indeterminate
        }}
        onChange={onToggle}
        className="size-4 shrink-0 accent-foreground"
      />
      {children}
    </label>
  )
}
