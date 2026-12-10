import Link from "next/link"
import { Plus } from "lucide-react"
import { Button } from "@bodash/ui/components/button"
import { LogoMark } from "@bodash/ui/components/logo"
import { cardKey } from "@bodash/core"
import { pinCard } from "@/app/actions"
import { DashboardEmpty } from "@/components/dashboard-empty"
import { DashboardGrid } from "@/components/dashboard-grid"
import { PageHeader } from "@/components/page-header"
import { ViewCard } from "@/components/view-card"
import { isDemo } from "@/lib/demo"
import { canAdmin, canEdit } from "@/lib/permissions"
import { connectors } from "@/lib/plugins"
import { getCatalog, getDashboard, listRepositories, listViews, resolveCards } from "@/lib/gateway"

/**
 * The main dashboard: cards (short versions of views), freely arranged —
 * drag by the handle, resize from the corner. Full views live under /views.
 */
export default async function DashboardPage(props: PageProps<"/">) {
  const { welcome } = await props.searchParams
  const [{ items }, views, repos, catalog] = await Promise.all([getDashboard(), listViews(), listRepositories(), getCatalog()])
  const cards = await resolveCards(items, catalog)
  const demo = isDemo()
  const [editable, admin] = await Promise.all([canEdit(), canAdmin()])
  const pinned = new Set(items.map((i) => i.viewId))
  const unpinned = views.filter((v) => !pinned.has(v.id))
  // Integrations whose cards show sample data: said once above the grid, not on every card.
  const sampleFrom = [
    ...new Set(
      cards.flatMap((c) =>
        c.widgets.filter((w) => w.mode === "mock" && w.widget.source).map((w) => connectors.get(w.widget.source!.connector)?.manifest.name ?? w.widget.source!.connector),
      ),
    ),
  ]

  return (
    <>
      <PageHeader
        title="Dashboard"
        actions={
          !editable ? undefined : (
            <Button asChild size="sm">
              <Link href="/views"><Plus data-icon="inline-start" /> Add view</Link>
            </Button>
          )
        }
      />
      <div className="space-y-6 p-6">
        {welcome && repos[0] && (
          <div className="flex items-center gap-4 rounded-xl border border-signal/40 bg-signal/10 px-5 py-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-700">
            <LogoMark className="size-8" />
            <div className="text-sm">
              <p className="font-medium">Your dashboard is unlocked.</p>
              <p className="text-muted-foreground">
                {repos[0].name} is scanned and {repos[0].integrations.length} {repos[0].integrations.length === 1 ? "integration was" : "integrations were"} found.{" "}
                <Link href="/setup" className="underline">Connect them</Link> and <Link href="/views" className="underline">add views</Link>.
              </p>
            </div>
          </div>
        )}

        {/* The demo says it once for the whole app, in the layout. */}
        {sampleFrom.length > 0 && !demo && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-muted px-4 py-3 text-sm">
            <p>
              These cards show <span className="font-semibold">sample data</span>. {admin ? `Connect ${listOf(sampleFrom)} to see your own.` : `An admin has to connect ${listOf(sampleFrom)} to show your own.`}
            </p>
            {admin && (
              <Button asChild size="sm" variant="outline">
                <Link href="/integrations">Connect</Link>
              </Button>
            )}
          </div>
        )}

        {cards.length > 0 ? (
          <DashboardGrid items={items} readOnly={!editable}>
            {cards.map((card) => (
              <div key={cardKey(card.item)}>
                <ViewCard card={card} />
              </div>
            ))}
          </DashboardGrid>
        ) : (
          <DashboardEmpty views={views} />
        )}

        {cards.length > 0 && unpinned.length > 0 && editable && (
          <section className="space-y-2">
            <h2 className="text-sm font-medium text-muted-foreground">Views without a card here</h2>
            <div className="flex flex-wrap gap-2">
              {unpinned.map((v) => (
                <form key={v.id} action={pinCard}>
                  <input type="hidden" name="viewId" value={v.id} />
                  <Button type="submit" size="sm">
                    <Plus data-icon="inline-start" /> {v.title}
                  </Button>
                </form>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  )
}

/** "A", "A and B", "A, B and C". */
function listOf(names: string[]) {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
}
