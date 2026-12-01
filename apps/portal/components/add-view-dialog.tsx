"use client"

import { useState } from "react"
import Link from "next/link"
import { Info, Loader2, Plus } from "lucide-react"
import { scopeKey, type Scope, type ScopeDimensionChoice } from "@bodash/core"
import { Button } from "@bodash/ui/components/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@bodash/ui/components/dialog"
import { cn } from "@bodash/ui/lib/utils"
import { useAddView } from "@/components/use-add-view"
import { Row } from "@/components/repo-checklist"
import { DimensionSections, fixedScopeSummary, useDimensionPicks } from "@/components/scope-dimensions"

/** A template card as the dialog shows it: label, size and a wireframe of its widgets. */
export interface CardOption {
  id: string
  title?: string
  size: { w: number; h: number }
  widgets: { block: string; w: number }[]
}

/** Wireframe of a card: its widgets on the card's 12-column grid, stat cards short, lists tall. */
function CardWireframe({ card }: { card: CardOption }) {
  return (
    <div className="grid grid-cols-12 content-start gap-1 rounded-md border bg-muted/40 p-1.5" style={{ aspectRatio: `${card.size.w} / ${card.size.h}` }} aria-hidden>
      {card.widgets.map((w, i) => (
        <div key={i} style={{ gridColumn: `span ${w.w} / span ${w.w}` }} className={cn("rounded-sm bg-foreground/10", w.block === "stat" || w.block === "stat-row" ? "h-3" : "h-7")} />
      ))}
    </div>
  )
}

/**
 * "Add to dashboard": add a suggested view with a chosen scope (one list per
 * dimension with 2+ values — repositories, accounts; everything preselected)
 * and chosen cards on the dashboard (main card preselected).
 * Once added, "Add with different scope…" (always shown) adds it for another
 * scope; the same template with the same scope again only pins cards.
 */
export function AddViewDialog({
  templateId,
  title,
  dimensions,
  cards,
  instances,
  open,
}: {
  templateId: string
  title: string
  /** Scope dimensions with their values (repositories, accounts); only those with 2+ values are shown. */
  dimensions: ScopeDimensionChoice[]
  cards: CardOption[]
  /** Views already made from this template — to say when the selection matches one. */
  instances: { id: string; scope?: Scope }[]
  /** Navigate to the view after adding. */
  open?: boolean
}) {
  const [isOpen, setOpen] = useState(false)
  const dims = useDimensionPicks(dimensions)
  const [chosen, setChosen] = useState(() => new Set(cards.slice(0, 1).map((c) => c.id)))
  const { add, pending } = useAddView(templateId, open)

  const scope = dims.toScope()
  const existing = instances.find((i) => scopeKey(i.scope) === scopeKey(scope))
  const fixed = fixedScopeSummary(dimensions)
  const hasRepos = dimensions.some((d) => d.id === "repo" && d.values.length)

  const reset = () => {
    dims.reset()
    setChosen(new Set(cards.slice(0, 1).map((c) => c.id)))
  }
  const toggleCard = (id: string) => {
    const next = new Set(chosen)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setChosen(next)
  }
  const submit = () => add({ scope, cards: cards.filter((c) => chosen.has(c.id)).map((c) => c.id) }, () => setOpen(false))

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) reset()
      }}
    >
      <DialogTrigger asChild>
        {instances.length ? (
          <Button size="sm" title="Add this view again with a different scope (other repositories or accounts)">
            <Plus data-icon="inline-start" /> Add with different scope…
          </Button>
        ) : (
          <Button size="sm">
            <Plus data-icon="inline-start" /> Add to dashboard
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add “{title}”</DialogTitle>
          <DialogDescription>
            {dims.shown.length ? "Pick what it reads from and which of its cards go on the dashboard." : "Pick which of its cards go on the dashboard."} Both can be changed later on the view.
          </DialogDescription>
        </DialogHeader>

        <DimensionSections picks={dims.picks} shown={dims.shown} set={dims.set} loading={dims.loading} framed />
        {instances.length > 0 && !dims.shown.length && hasRepos && (
          <p className="flex items-start gap-1.5 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" />
            <span>
              There is only one repository and one account, so the scope cannot differ yet — this only pins the chosen cards.{" "}
              <Link className="underline" href="/repositories/add">Add a repository</Link> or another account to add the view for it.
            </span>
          </p>
        )}
        {!hasRepos ? (
          <p className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">No repositories scanned yet — the view shows sample data until you add one.</p>
        ) : (
          fixed && <p className="text-xs text-muted-foreground">Reads from {fixed}.</p>
        )}

        <section className="space-y-2">
          <h3 className="flex items-baseline justify-between text-sm font-medium">
            Cards on the dashboard
            <span className="text-xs font-normal text-muted-foreground tabular-nums">{chosen.size} of {cards.length}</span>
          </h3>
          <ul className="grid gap-2 sm:grid-cols-2" role="list">
            {cards.map((c, i) => (
              <li key={c.id} className={cn("rounded-lg border transition-colors", chosen.has(c.id) && "border-foreground/40 bg-muted/30")}>
                <Row checked={chosen.has(c.id)} onToggle={() => toggleCard(c.id)}>
                  <span className="truncate font-medium">{c.title ?? (i === 0 ? "Main card" : c.id)}</span>
                  <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">{c.size.w}×{c.size.h}</span>
                </Row>
                <div className="px-3 pb-3">
                  <CardWireframe card={c} />
                </div>
              </li>
            ))}
          </ul>
          {chosen.size === 0 && <p className="text-xs text-muted-foreground">No card — the view is only listed under Views; pin cards later from its page.</p>}
        </section>

        <DialogFooter className="items-center gap-3 sm:justify-between">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {dims.empty ? (
              `Pick at least one in ${dims.empty.label.toLowerCase()}.`
            ) : existing ? (
              <>
                <Info className="size-3.5 shrink-0" /> Already added with this scope — only the chosen cards will be pinned.
              </>
            ) : null}
          </p>
          <div className="flex gap-2">
            <DialogClose asChild>
              <Button size="sm" variant="ghost" disabled={pending}>Cancel</Button>
            </DialogClose>
            <Button size="sm" onClick={submit} disabled={pending || !!dims.empty || dims.loading.length > 0 || (!!existing && chosen.size === 0)}>
              {pending ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Plus data-icon="inline-start" />}
              {existing ? "Pin cards" : "Add view"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
