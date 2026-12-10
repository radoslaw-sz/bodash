import Link from "next/link"
import { Plus, Settings2 } from "lucide-react"
import type { ViewSpec } from "@bodash/core"
import { Button } from "@bodash/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { pinCard } from "@/app/actions"
import { getBrowseCatalog } from "@/lib/browse"
import { viewCards } from "@/lib/gateway"
import { canEdit } from "@/lib/permissions"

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
  const [{ viewGroups }, editable] = await Promise.all([getBrowseCatalog(), canEdit()])
  const suggestions = viewGroups
    .filter((g) => !!g.integration.confidence || g.integration.status === "connected")
    .flatMap((g) => g.views)
    .filter((v) => !v.dismissed && !v.instances.length).length

  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-center gap-x-4 gap-y-3 border bg-card px-5 py-4">
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold">{views.length ? "No cards on the dashboard yet" : "No views yet"}</p>
          <p className="text-muted-foreground">
            {!editable
              ? "An editor puts cards here. Meanwhile you can browse the views."
              : views.length
              ? "Pick cards from your views below, or add another view."
              : suggestions
                ? `${suggestions} ${suggestions === 1 ? "view is" : "views are"} suggested for your repositories. You can also ask your AI agent to build one.`
                : "Add a view from the templates, or ask your AI agent to build one."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant={views.length ? "outline" : "default"}>
            <Link href="/views">{editable && <Plus data-icon="inline-start" />} {editable ? "Add view" : "Browse views"}</Link>
          </Button>
          <Button asChild size="sm" variant="ghost">
            <Link href="/setup"><Settings2 data-icon="inline-start" /> Setup</Link>
          </Button>
        </div>
      </section>

      {editable && views.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">Your views</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {views.map((v) => <ViewPick key={v.id} view={v} />)}
          </div>
        </section>
      )}
    </div>
  )
}
