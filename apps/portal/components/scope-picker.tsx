"use client"

import { useMemo, useState, useTransition } from "react"
import { Check, Loader2, Search } from "lucide-react"
import type { RepoScope } from "@bodash/core"
import { Button } from "@bodash/ui/components/button"
import { Input } from "@bodash/ui/components/input"
import { setViewScope } from "@/app/actions"
import { RepoMark } from "@/components/repo-identity"

type RepoRef = { id: string; name: string }

/**
 * A view's default repositories as a checklist: "All repositories" on top checks
 * every repository (and keeps future ones), or pick individual ones. A search box
 * filters the list. "Save this view" is enabled once the selection changed.
 * Widgets with their own `source.repos` keep them.
 */
export function ScopePicker({ viewId, repos, scope }: { viewId: string; repos: RepoRef[]; scope: RepoScope | undefined }) {
  const allIds = repos.map((r) => r.id)
  const toSet = (s: RepoScope | undefined) => new Set(!s || s === "*" ? allIds : s.filter((id) => allIds.includes(id)))
  const [saved, setSaved] = useState(() => toSet(scope))
  const [picked, setPicked] = useState(() => toSet(scope))
  const [query, setQuery] = useState("")
  const [pending, startTransition] = useTransition()
  const [justSaved, setJustSaved] = useState(false)

  const all = picked.size === repos.length
  const some = picked.size > 0 && !all
  const dirty = picked.size !== saved.size || [...picked].some((id) => !saved.has(id))
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? repos.filter((r) => r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q)) : repos
  }, [repos, query])

  const update = (next: Set<string>) => {
    setPicked(next)
    setJustSaved(false)
  }
  const toggleAll = () => update(new Set(all ? [] : allIds))
  const toggle = (id: string) => {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    update(next)
  }
  const save = () =>
    startTransition(async () => {
      // Every repository checked = "all" (new repositories join automatically).
      await setViewScope(viewId, all ? "*" : [...picked])
      setSaved(new Set(picked))
      setJustSaved(true)
    })

  if (!repos.length) return null

  return (
    <section className="w-full max-w-md overflow-hidden rounded-lg border bg-card" aria-label="Repositories">
      <header className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <div>
          <h2 className="text-sm font-medium">Repositories</h2>
          <p className="text-xs text-muted-foreground">Which repositories this view shows data from.</p>
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {all ? "All" : `${picked.size} of ${repos.length}`}
        </span>
      </header>

      <div className="relative border-b px-3 py-2">
          <Search className="pointer-events-none absolute top-1/2 left-5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search repositories…" className="h-8 pl-7 text-sm" aria-label="Search repositories" />
      </div>

      <ul className="max-h-72 overflow-y-auto py-1" role="list">
        {!query.trim() && (
          <li className="mb-1 border-b pb-1">
            <Row checked={all} indeterminate={some} onToggle={toggleAll}>
              <span className="font-medium">All repositories</span>
              <span className="ml-auto text-xs text-muted-foreground">incl. ones added later</span>
            </Row>
          </li>
        )}
        {shown.map((r) => (
          <li key={r.id}>
            <Row checked={picked.has(r.id)} onToggle={() => toggle(r.id)}>
              <RepoMark repoId={r.id} name={r.name} size="sm" />
              <span className="truncate">{r.name}</span>
            </Row>
          </li>
        ))}
        {!shown.length && <li className="px-3 py-2 text-sm text-muted-foreground">No repository matches “{query}”.</li>}
      </ul>

      <footer className="flex items-center justify-end gap-3 border-t bg-muted/30 px-3 py-2">
        {!picked.size ? (
          <span className="mr-auto text-xs text-muted-foreground">Pick at least one repository.</span>
        ) : justSaved && !dirty ? (
          <span className="mr-auto inline-flex items-center gap-1 text-xs text-success">
            <Check className="size-3" /> Saved
          </span>
        ) : null}
        <Button size="sm" onClick={save} disabled={!dirty || !picked.size || pending}>
          {pending && <Loader2 data-icon="inline-start" className="animate-spin" />}
          Save this view
        </Button>
      </footer>
    </section>
  )
}

function Row({ checked, indeterminate, onToggle, children }: { checked: boolean; indeterminate?: boolean; onToggle: () => void; children: React.ReactNode }) {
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
