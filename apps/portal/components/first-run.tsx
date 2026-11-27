import { Button } from "@devportal/ui/components/button"
import { LogoMark } from "@devportal/ui/components/logo"
import { loadDemoScan } from "@/app/actions"
import { HowToScan } from "@/components/how-to-scan"
import { RefreshWhileWaiting } from "@/components/refresh-while-waiting"
import { ScanProgressCard } from "@/components/scan-progress"
import { store } from "@/lib/gateway"

/** Shown instead of the whole Portal until the first repository scan arrives. */
export async function FirstRun() {
  const progress = await store.listProgress()
  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      <div className="w-full max-w-4xl space-y-8">
        <div className="space-y-3">
          <LogoMark className="size-10" />
          <h1 className="text-2xl font-semibold">Welcome to DevPortal</h1>
          <p className="max-w-2xl text-muted-foreground">
            The Portal has no AI inside — discovery is done by your AI agent. Scan a repository with one of the options
            below; the dashboard unlocks as soon as the first scan result arrives.
          </p>
        </div>

        {progress.length > 0 ? (
          <div className="space-y-3">
            {progress.map((p) => <ScanProgressCard key={p.repoId} progress={p} />)}
          </div>
        ) : (
          <HowToScan />
        )}

        <div className="flex justify-end border-t pt-6">
          <form action={loadDemoScan}>
            <Button variant="outline" size="sm">Use demo scan result</Button>
          </form>
        </div>
      </div>
      <RefreshWhileWaiting redirectTo="/onboarding" />
    </main>
  )
}
