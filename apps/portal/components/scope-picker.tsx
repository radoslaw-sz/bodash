"use client"

import { useState, useTransition } from "react"
import { Check, Loader2 } from "lucide-react"
import { scopeKey, type Scope, type ScopeDimensionChoice } from "@bodash/core"
import { Button } from "@bodash/ui/components/button"
import { setViewScope } from "@/app/actions"
import { DimensionSections, useDimensionPicks } from "@/components/scope-dimensions"

/**
 * A view's default scope: one checklist per dimension with something to choose
 * (2+ repositories, 2+ accounts…); nothing when there is nothing to choose.
 * "Save this view" is enabled once the selection changed. Widgets that set a
 * dimension in their own `source.scope` keep it.
 */
export function ScopePicker({ viewId, dimensions, scope }: { viewId: string; dimensions: ScopeDimensionChoice[]; scope: Scope | undefined }) {
  const { picks, shown, set, toScope, empty, loading } = useDimensionPicks(dimensions, scope)
  const [saved, setSaved] = useState(() => scopeKey(toScope()))
  const [pending, startTransition] = useTransition()
  const [justSaved, setJustSaved] = useState(false)

  const current = toScope(picks)
  const dirty = scopeKey(current) !== saved

  const save = () =>
    startTransition(async () => {
      await setViewScope(viewId, current)
      setSaved(scopeKey(current))
      setJustSaved(true)
    })

  if (!shown.length) return null

  return (
    <section className="w-full max-w-md overflow-hidden rounded-lg border bg-card" aria-label="Scope">
      <header className="border-b px-3 py-2">
        <h2 className="text-sm font-medium">Scope</h2>
        <p className="text-xs text-muted-foreground">What this view shows data from.</p>
      </header>

      <div className="space-y-3 py-2 [&_h3]:px-3">
        <DimensionSections
          loading={loading}
          picks={picks}
          shown={shown}
          set={(dim, next) => {
            set(dim, next)
            setJustSaved(false)
          }}
        />
      </div>

      <footer className="flex items-center justify-end gap-3 border-t bg-muted/30 px-3 py-2">
        {empty ? (
          <span className="mr-auto text-xs text-muted-foreground">Pick at least one in {empty.label.toLowerCase()}.</span>
        ) : justSaved && !dirty ? (
          <span className="mr-auto inline-flex items-center gap-1 text-xs text-success">
            <Check className="size-3" /> Saved
          </span>
        ) : null}
        <Button size="sm" onClick={save} disabled={!dirty || !!empty || pending || loading.length > 0}>
          {pending && <Loader2 data-icon="inline-start" className="animate-spin" />}
          Save this view
        </Button>
      </footer>
    </section>
  )
}
