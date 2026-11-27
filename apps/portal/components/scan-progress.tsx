import { Check, CircleX, PauseCircle } from "lucide-react"
import { progressState, SCAN_STEP_LABELS, SCAN_STEPS, type ScanProgress } from "@devportal/core"
import { Badge } from "@devportal/ui/components/badge"
import { Button } from "@devportal/ui/components/button"
import { Card } from "@devportal/ui/components/card"
import { cn } from "@devportal/ui/lib/utils"
import { deleteScan } from "@/app/actions"

/*
 * Presentational only (no hooks), so it renders both from server pages and from
 * the polling first-run screen. New events / findings / steps animate on mount;
 * re-renders keep keyed elements, so only what is new moves.
 */

const STATE_LABEL = { running: "Scanning", stalled: "No updates for a while", done: "Scan complete", failed: "Scan failed" } as const

const FINDING_LABEL = { app: "app", deployTarget: "deploy", integration: "integration", proposal: "proposal", note: "note" } as const

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })

const enter = "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500 motion-safe:fill-mode-both"

type StepState = "done" | "active" | "pending" | "failed"

function stepStates(progress: ScanProgress, state: ReturnType<typeof progressState>): StepState[] {
  const current = progress.events.at(-1)?.step
  const reached = new Set(progress.events.map((e) => e.step))
  const currentIdx = current ? SCAN_STEPS.indexOf(current) : -1
  return SCAN_STEPS.map((s, i) => {
    if (state === "done") return "done"
    if (state === "failed" && s === current) return "failed"
    if (s === current && state === "running") return "active"
    return reached.has(s) || i < currentIdx ? "done" : "pending"
  })
}

function StatusIcon({ state }: { state: ReturnType<typeof progressState> }) {
  return (
    <span className="relative flex size-9 shrink-0 items-center justify-center">
      {state === "running" && (
        <>
          <span className="absolute inset-0 rounded-full bg-signal/25 motion-safe:animate-ping" />
          <span className="relative size-3 rounded-full bg-signal" />
        </>
      )}
      {state === "done" && (
        <span className="flex size-9 items-center justify-center rounded-full bg-success/15 text-success motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:duration-500">
          <Check className="size-5" strokeWidth={2.5} />
        </span>
      )}
      {state === "stalled" && <PauseCircle className="size-7 text-warning" />}
      {state === "failed" && <CircleX className="size-7 text-destructive" />}
    </span>
  )
}

function Stepper({ states, counts }: { states: StepState[]; counts: number[] }) {
  return (
    <ol className="grid grid-cols-5">
      {SCAN_STEPS.map((s, i) => {
        const st = states[i]
        return (
          <li key={s} className="relative flex flex-col items-center gap-2 text-center">
            {i > 0 && (
              <span aria-hidden className="absolute top-3.5 right-1/2 h-0.5 w-full -translate-y-1/2 overflow-hidden bg-border">
                <span
                  className={cn("block h-full origin-left bg-success transition-transform duration-700 ease-out", st === "pending" ? "scale-x-0" : "scale-x-100", st === "active" && "bg-signal")}
                />
              </span>
            )}
            <span
              className={cn(
                "relative z-10 flex size-7 items-center justify-center rounded-full border-2 bg-card text-xs font-medium transition-colors duration-500",
                st === "done" && "border-success bg-success text-background",
                st === "active" && "border-signal text-signal-foreground",
                st === "pending" && "border-dashed border-muted-foreground/40 text-muted-foreground",
                st === "failed" && "border-destructive bg-destructive text-background",
              )}
            >
              {st === "done" ? (
                <Check className="size-3.5 motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:duration-300" strokeWidth={3} />
              ) : st === "failed" ? (
                <CircleX className="size-3.5" />
              ) : (
                i + 1
              )}
              {st === "active" && <span className="absolute -inset-1 rounded-full border-2 border-signal/40 motion-safe:animate-ping" />}
            </span>
            <span className={cn("px-0.5 text-[10px] leading-tight sm:text-xs", st === "pending" ? "text-muted-foreground" : "font-medium")}>{SCAN_STEP_LABELS[s]}</span>
            {(counts[i] ?? 0) > 0 && (
              <span key={counts[i]} className="font-mono text-[10px] text-muted-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500">
                {counts[i]} found
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/**
 * One card per repository. `removable` shows Remove, which deletes the repo's scan
 * result and its progress log. `collapsed` folds the timeline (older, finished runs).
 */
export function ScanProgressCard({
  progress,
  removable = true,
  collapsed = false,
  mark,
  className,
  ...rest
}: { progress: ScanProgress; removable?: boolean; collapsed?: boolean; mark?: React.ReactNode } & React.ComponentProps<"div">) {
  const state = progressState(progress)
  const states = stepStates(progress, state)
  const counts = SCAN_STEPS.map((s) => progress.events.filter((e) => e.step === s).reduce((n, e) => n + e.findings.length, 0))
  const doneCount = states.filter((s) => s === "done").length
  const pct = state === "done" ? 100 : Math.round(((doneCount + (states.includes("active") ? 0.5 : 0)) / SCAN_STEPS.length) * 100)

  return (
    <Card className={cn("gap-0 overflow-hidden p-0", enter, className)} {...rest}>
      <div className="h-1 bg-muted">
        <div
          className={cn("h-full transition-[width] duration-1000 ease-out", state === "done" ? "bg-success" : state === "failed" ? "bg-destructive" : "bg-signal")}
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="flex flex-col gap-8 p-5 sm:p-8">
        <header className="flex items-start gap-4">
          <StatusIcon state={state} />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {mark}
              <h3 className="text-lg font-semibold tracking-tight">{progress.repoName ?? progress.repoId}</h3>
              <span className="truncate font-mono text-xs text-muted-foreground">{progress.repoId}</span>
            </div>
            <p className="text-sm text-muted-foreground">
              <span className={cn("font-medium", state === "running" ? "text-signal-foreground" : state === "done" ? "text-success" : state === "failed" ? "text-destructive" : "text-warning")}>
                {STATE_LABEL[state]}
                {state === "running" && <span className="motion-safe:animate-pulse">…</span>}
              </span>
              {" · "}started <span suppressHydrationWarning>{time(progress.startedAt)}</span>
              {state !== "done" && (
                <>
                  {" · "}last update <span suppressHydrationWarning>{time(progress.updatedAt)}</span>
                </>
              )}
            </p>
          </div>
          {removable && state !== "running" && (
            <form action={deleteScan}>
              <input type="hidden" name="repoId" value={progress.repoId} />
              <Button size="sm" variant="ghost">Remove</Button>
            </form>
          )}
        </header>

        <Stepper states={states} counts={counts} />

        {progress.summary && (
          <p className={cn("rounded-lg bg-success/10 px-4 py-3 text-sm text-success", enter)}>{progress.summary}</p>
        )}

        {collapsed && state === "failed" && progress.events.at(-1)?.error && (
          <p className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">{progress.events.at(-1)!.error}</p>
        )}

        {progress.events.length > 0 &&
          (collapsed ? (
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground">Scan log ({progress.events.length} steps)</summary>
              <div className="pt-4"><ScanTimeline progress={progress} /></div>
            </details>
          ) : (
            <ScanTimeline progress={progress} />
          ))}
      </div>
    </Card>
  )
}

export function ScanTimeline({ progress }: { progress: ScanProgress }) {
  const last = progress.events.length - 1
  const running = progress.status === "running"
  return (
    <ul className="relative space-y-6">
      <span aria-hidden className="absolute top-2 bottom-2 left-[5px] w-px bg-border" />
      {progress.events.map((e, i) => (
        <li key={i} className={cn("relative space-y-2 pl-7", enter)}>
          <span
            aria-hidden
            className={cn(
              "absolute top-1.5 left-0 size-[11px] rounded-full border-2 border-card",
              e.error ? "bg-destructive" : i === last && running ? "bg-signal" : "bg-muted-foreground/50",
            )}
          />
          {i === last && running && <span aria-hidden className="absolute top-1.5 left-0 size-[11px] rounded-full bg-signal/50 motion-safe:animate-ping" />}
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <span className="text-sm font-medium">{SCAN_STEP_LABELS[e.step]}</span>
            <span suppressHydrationWarning className="font-mono text-[11px] text-muted-foreground">{time(e.at)}</span>
          </div>
          <p className="text-sm text-muted-foreground">{e.message}</p>
          {e.error && <p className="text-sm text-destructive">{e.error}</p>}
          {e.findings.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {e.findings.map((f, j) => (
                <Badge
                  key={j}
                  variant="outline"
                  title={f.detail}
                  className="h-auto gap-1.5 py-1 font-normal motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-300 motion-safe:fill-mode-both"
                  style={{ animationDelay: `${150 + j * 70}ms` }}
                >
                  <span className="text-muted-foreground">{FINDING_LABEL[f.kind]}</span>
                  <span>{f.label}</span>
                  {f.detail && <span className="hidden text-muted-foreground sm:inline">· {f.detail}</span>}
                </Badge>
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
