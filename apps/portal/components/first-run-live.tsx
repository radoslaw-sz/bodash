"use client"

import { useCallback, useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { ArrowRight, Check, Loader2 } from "lucide-react"
import type { ScanProgress, ScanResult } from "@bodash/core"
import { Button } from "@bodash/ui/components/button"
import { cn } from "@bodash/ui/lib/utils"
import { loadDemoScan } from "@/app/actions"
import { ScanProgressCard } from "@/components/scan-progress"

const POLL_MS = 1500
/** How long "Scan complete" stays on screen before the page fades into the Overview. */
const HOLD_MS = 2800
const FADE_MS = 700
const AFTER_ONBOARDING = "/?welcome=1"

type Phase = "waiting" | "complete" | "leaving"

/**
 * Live part of the first-run screen. Polls the Portal API itself instead of
 * re-rendering the layout: a server refresh would swap the layout to the full
 * Portal the moment a scan lands. Here the finished scan is shown first, then
 * the screen fades out and navigates to the Overview.
 */
export function FirstRunLive({ initialProgress, howTo, editable }: { initialProgress: ScanProgress[]; howTo: React.ReactNode; /** false: only watch (no removing a run, no demo scan). */ editable: boolean }) {
  const router = useRouter()
  const [progress, setProgress] = useState(initialProgress)
  const [scan, setScan] = useState<ScanResult>()
  const [phase, setPhase] = useState<Phase>("waiting")
  const [demoPending, startDemo] = useTransition()
  const phaseRef = useRef<Phase>("waiting")

  const leave = useCallback(() => {
    if (phaseRef.current === "leaving") return
    phaseRef.current = "leaving"
    setPhase("leaving")
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    setTimeout(() => {
      router.push(AFTER_ONBOARDING)
      router.refresh()
    }, reduce ? 0 : FADE_MS)
  }, [router])

  const poll = useCallback(async () => {
    if (phaseRef.current !== "waiting") return
    const get = <T,>(url: string) =>
      fetch(url, { cache: "no-store" })
        .then((r) => r.json() as Promise<T>)
        .catch(() => undefined)
    const [p, s] = await Promise.all([get<{ progress: ScanProgress[] }>("/api/scan/progress"), get<{ scans: ScanResult[] }>("/api/scans")])
    if (p?.progress) setProgress(p.progress)
    if (s?.scans?.length && phaseRef.current === "waiting") {
      phaseRef.current = "complete"
      setScan(s.scans[0])
      setPhase("complete")
    }
  }, [])

  useEffect(() => {
    const id = setInterval(poll, POLL_MS)
    return () => clearInterval(id)
  }, [poll])

  useEffect(() => {
    if (phase !== "complete") return
    const id = setTimeout(leave, HOLD_MS)
    return () => clearTimeout(id)
  }, [phase, leave])

  const shown = phase === "waiting" ? progress : progress.filter((p) => p.status === "done" || p.repoId === scan?.repo.id)

  return (
    <div
      className={cn(
        "space-y-10 transition-[opacity,transform,filter] ease-in",
        phase === "leaving" && "pointer-events-none translate-y-2 scale-[0.985] opacity-0 blur-[2px]",
      )}
      style={{ transitionDuration: `${FADE_MS}ms` }}
    >
      {phase !== "waiting" && scan && <CompleteBanner scan={scan} onContinue={leave} />}

      {shown.length > 0 ? (
        <div className="space-y-6">
          {shown.map((p) => <ScanProgressCard key={p.repoId} progress={p} removable={editable && phase === "waiting"} />)}
        </div>
      ) : phase === "waiting" ? (
        howTo
      ) : null}

      {editable && phase === "waiting" && (
        <div className="flex justify-end border-t pt-6">
          <Button
            variant="outline"
            size="sm"
            disabled={demoPending}
            onClick={() =>
              startDemo(async () => {
                await loadDemoScan()
                await poll()
              })
            }
          >
            {demoPending && <Loader2 className="animate-spin" />}
            Use demo scan result
          </Button>
        </div>
      )}
    </div>
  )
}

function CompleteBanner({ scan, onContinue }: { scan: ScanResult; onContinue: () => void }) {
  const stats = [
    [scan.apps.length, scan.apps.length === 1 ? "app" : "apps"],
    [scan.integrations.length, scan.integrations.length === 1 ? "integration" : "integrations"],
    [scan.proposals?.length ?? 0, "connector proposals"],
  ] as const
  return (
    <section className="overflow-hidden rounded-xl border bg-card motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-700">
      <div className="flex flex-col gap-6 p-6 sm:flex-row sm:items-center sm:p-8">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-success/15 text-success motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:duration-500">
          <Check className="size-6" strokeWidth={2.5} />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="text-xl font-semibold tracking-tight">{scan.repo.name} is scanned</h2>
          <p className="text-sm text-muted-foreground">
            {stats.map(([n, label], i) => (
              <span
                key={label}
                className="motion-safe:animate-in motion-safe:fade-in motion-safe:fill-mode-both motion-safe:duration-500"
                style={{ animationDelay: `${300 + i * 150}ms` }}
              >
                {i > 0 && " · "}
                <span className="font-mono font-medium text-foreground tabular-nums">{n}</span> {label}
              </span>
            ))}
          </p>
          <p className="pt-1 text-sm text-muted-foreground">Next: the overview — connect integrations and pick your first views.</p>
        </div>
        <Button onClick={onContinue} className="shrink-0">
          Continue <ArrowRight />
        </Button>
      </div>
      <div className="h-1 bg-muted">
        <div className="h-full origin-left bg-signal motion-safe:animate-[dp-countdown_linear_forwards]" style={{ animationDuration: `${HOLD_MS}ms` }} />
      </div>
    </section>
  )
}
