import { LogoMark } from "@bodash/ui/components/logo"
import { Button } from "@bodash/ui/components/button"
import { skipOnboarding } from "@/app/actions"
import { FirstRunLive } from "@/components/first-run-live"
import { HowToScan } from "@/components/how-to-scan"
import { ThemeToggle } from "@/components/theme-toggle"
import { store } from "@/lib/gateway"

/** Shown instead of the whole Portal until the first repository scan arrives. */
export async function FirstRun() {
  const progress = await store.progress.list()
  return (
    <main className="flex min-h-svh justify-center px-6 py-16 sm:py-24">
      <div className="w-full max-w-4xl space-y-12">
        <div className="space-y-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-700">
          <div className="flex items-start justify-between gap-4">
            <LogoMark className="size-11" />
            <div className="flex items-center gap-1">
              <ThemeToggle />
              <form action={skipOnboarding}>
                <Button type="submit" size="sm" variant="ghost" className="text-muted-foreground" title="Open the Portal now — add repositories and integrations later">
                  Skip for now
                </Button>
              </form>
            </div>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight">Welcome to BoDash</h1>
          <p className="max-w-2xl text-muted-foreground">
            The Portal has no AI inside — discovery is done by your AI agent. Scan a repository with one of the options
            below; the dashboard unlocks as soon as the first scan result arrives — or skip and set things up later.
          </p>
        </div>
        <FirstRunLive initialProgress={progress} howTo={<HowToScan />} />
      </div>
    </main>
  )
}
