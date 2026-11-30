import Link from "next/link"
import { LayoutGrid, Plus, Settings2 } from "lucide-react"
import { Button } from "@bodash/ui/components/button"
import { LogoMark } from "@bodash/ui/components/logo"
import { cardKey } from "@bodash/core"
import { pinCard } from "@/app/actions"
import { DashboardGrid } from "@/components/dashboard-grid"
import { PageHeader } from "@/components/page-header"
import { ViewCard } from "@/components/view-card"
import { getCatalog, getDashboard, listRepositories, listViews, resolveCards } from "@/lib/gateway"

/**
 * The main dashboard: cards (short versions of views), freely arranged —
 * drag by the handle, resize from the corner. Full views live under /views.
 */
export default async function DashboardPage(props: PageProps<"/">) {
  const { welcome } = await props.searchParams
  const [{ items }, views, repos, catalog] = await Promise.all([getDashboard(), listViews(), listRepositories(), getCatalog()])
  const cards = await resolveCards(items, catalog)
  const pinned = new Set(items.map((i) => i.viewId))
  const unpinned = views.filter((v) => !pinned.has(v.id))

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Cards from your views — drag by the handle, resize from the corner. Open a card for the full view."
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/views"><Plus data-icon="inline-start" /> Add view</Link>
          </Button>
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

        {cards.length > 0 ? (
          <DashboardGrid items={items}>
            {cards.map((card) => (
              <div key={cardKey(card.item)}>
                <ViewCard card={card} />
              </div>
            ))}
          </DashboardGrid>
        ) : (
          <div className="flex flex-col items-start gap-3 rounded-xl border-2 border-dashed border-muted-foreground/20 p-6 text-sm text-muted-foreground">
            <LayoutGrid className="size-5" />
            <p>
              {views.length
                ? "No cards yet. Each view has a short version — put the ones you want to glance at here."
                : "No views yet. Add a suggested view or ask your AI agent to create one — its card lands here."}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant={views.length ? "outline" : "default"}>
                <Link href="/views"><Plus data-icon="inline-start" /> Browse views</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/setup"><Settings2 data-icon="inline-start" /> Setup</Link>
              </Button>
            </div>
          </div>
        )}

        {unpinned.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-sm font-medium text-muted-foreground">Views without a card here</h2>
            <div className="flex flex-wrap gap-2">
              {unpinned.map((v) => (
                <form key={v.id} action={pinCard}>
                  <input type="hidden" name="viewId" value={v.id} />
                  <Button type="submit" size="sm" variant="outline">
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
