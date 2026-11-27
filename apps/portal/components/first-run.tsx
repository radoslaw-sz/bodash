import { LogoMark } from "@devportal/ui/components/logo"
import { FirstRunLive } from "@/components/first-run-live"
import { HowToScan } from "@/components/how-to-scan"
import { store } from "@/lib/gateway"

/** Shown instead of the whole Portal until the first repository scan arrives. */
export async function FirstRun() {
  const progress = await store.listProgress()
  return (
    <main className="flex min-h-svh justify-center px-6 py-16 sm:py-24">
      <div className="w-full max-w-4xl space-y-12">
        <div className="space-y-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-700">
          <LogoMark className="size-11" />
          <h1 className="text-3xl font-semibold tracking-tight">Welcome to DevPortal</h1>
          <p className="max-w-2xl text-muted-foreground">
            The Portal has no AI inside — discovery is done by your AI agent. Scan a repository with one of the options
            below; the dashboard unlocks as soon as the first scan result arrives.
          </p>
        </div>
        <FirstRunLive initialProgress={progress} howTo={<HowToScan />} />
      </div>
    </main>
  )
}
