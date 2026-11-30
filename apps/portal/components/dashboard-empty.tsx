import Link from "next/link"
import { LayoutGrid, Plus, Settings2 } from "lucide-react"
import type { ViewSpec } from "@bodash/core"
import { Button } from "@bodash/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { pinCard } from "@/app/actions"
import { getBrowseCatalog } from "@/lib/browse"
import { viewCards } from "@/lib/gateway"

/** One saved view with a pin button per card (first = main card). */
function ViewPick({ view }: { view: ViewSpec }) {
  const cards = viewCards(view)
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          <Link href={`/views/${view.id}`} className="hover:underline">{view.title}</Link>
        </CardTitle>
        {view.description && <CardDescription>{view.description}</CardDescription>}
      </CardHeader>
      <CardContent className="mt-auto flex flex-wrap gap-2">
        {cards.map((card, i) => (
          <form key={card.id} action={pinCard}>
            <input type="hidden" name="viewId" value={view.id} />
            <input type="hidden" name="cardId" value={card.id} />
            <Button type="submit" size="sm" variant={i === 0 ? "default" : "outline"}>
              <Plus data-icon="inline-start" />
              {cards.length === 1 ? "Add card" : (card.title ?? (i === 0 ? "Main card" : card.id))}
            </Button>
          </form>
        ))}
      </CardContent>
    </Card>
  )
}

/**
 * The dashboard without any card: first the views already added (pick their
 * cards), then a pointer to Views for adding another one.
 */
export async function DashboardEmpty({ views }: { views: ViewSpec[] }) {
  const { viewGroups } = await getBrowseCatalog()
  const suggestions = viewGroups
    .filter((g) => !!g.integration.confidence || g.integration.status === "connected")
    .flatMap((g) => g.views)
    .filter((v) => !v.dismissed && !v.instances.length).length

  return (
    <div className="space-y-8">
      <div className="flex items-start gap-3 rounded-xl border-2 border-dashed border-muted-foreground/20 p-6 text-sm text-muted-foreground">
        <LayoutGrid className="mt-0.5 size-5 shrink-0" />
        <p>
          {views.length
            ? "No cards yet. Each view has short versions (cards) — pick the ones you want to glance at here."
            : "No views yet. Add a suggested view or ask your AI agent to create one — its card lands here."}
        </p>
      </div>

      {views.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Your views</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {views.map((v) => <ViewPick key={v.id} view={v} />)}
          </div>
        </section>
      )}

      <section className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border bg-muted/30 px-5 py-4">
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium">{views.length ? "Or add another view" : "Start with a view"}</p>
          <p className="text-muted-foreground">
            {suggestions
              ? `${suggestions} ${suggestions === 1 ? "view is" : "views are"} suggested for your repositories and integrations.`
              : "Browse view templates or ask your AI agent to create one."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant={views.length ? "outline" : "default"}>
            <Link href="/views"><Plus data-icon="inline-start" /> Browse views</Link>
          </Button>
          <Button asChild size="sm" variant="ghost">
            <Link href="/setup"><Settings2 data-icon="inline-start" /> Setup</Link>
          </Button>
        </div>
      </section>
    </div>
  )
}
