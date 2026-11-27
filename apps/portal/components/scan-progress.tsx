import { CheckCircle2, CircleDashed, CircleX, Loader2, PauseCircle } from "lucide-react"
import { progressState, SCAN_STEP_LABELS, SCAN_STEPS, type ScanProgress } from "@devportal/core"
import { Badge } from "@devportal/ui/components/badge"
import { Button } from "@devportal/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@devportal/ui/components/card"
import { dismissProgress } from "@/app/actions"

const STATE = {
  running: { label: "Scanning…", icon: <Loader2 className="size-4 animate-spin text-blue-500" /> },
  stalled: { label: "No updates for a while", icon: <PauseCircle className="size-4 text-amber-500" /> },
  done: { label: "Done", icon: <CheckCircle2 className="size-4 text-emerald-500" /> },
  failed: { label: "Failed", icon: <CircleX className="size-4 text-red-500" /> },
} as const

const FINDING_LABEL = { app: "app", deployTarget: "deploy", integration: "integration", proposal: "proposal", note: "note" } as const

const time = (iso: string) => new Date(iso).toLocaleTimeString()

export function ScanProgressCard({ progress }: { progress: ScanProgress }) {
  const state = progressState(progress)
  const reached = new Set(progress.events.map((e) => e.step))
  const current = progress.events.at(-1)?.step
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            {STATE[state].icon}
            {progress.repoName ?? progress.repoId}
            <span className="font-mono text-xs font-normal text-muted-foreground">{progress.repoId}</span>
          </span>
          {state !== "running" && (
            <form action={dismissProgress}>
              <input type="hidden" name="repoId" value={progress.repoId} />
              <Button size="sm" variant="ghost">Dismiss</Button>
            </form>
          )}
        </CardTitle>
        <CardDescription>
          {STATE[state].label} · started {time(progress.startedAt)} · last update {time(progress.updatedAt)}
          {progress.summary && ` · ${progress.summary}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="flex flex-wrap gap-1.5">
          {SCAN_STEPS.map((s) => {
            const active = state === "running" && s === current
            return (
              <li key={s}>
                <Badge variant={reached.has(s) || state === "done" ? "secondary" : "outline"} className={active ? "border-blue-500" : undefined}>
                  {reached.has(s) || state === "done" ? <CheckCircle2 className="size-3" /> : <CircleDashed className="size-3" />}
                  {SCAN_STEP_LABELS[s]}
                </Badge>
              </li>
            )
          })}
        </ol>
        <ScanTimeline progress={progress} />
      </CardContent>
    </Card>
  )
}

export function ScanTimeline({ progress }: { progress: ScanProgress }) {
  return (
    <ul className="space-y-2 border-l pl-4 text-sm">
      {progress.events.map((e, i) => (
        <li key={i} className="space-y-1">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-mono text-xs text-muted-foreground">{time(e.at)}</span>
            <span className="font-medium">{SCAN_STEP_LABELS[e.step]}</span>
            <span className="text-muted-foreground">{e.message}</span>
          </div>
          {e.error && <p className="text-red-500">{e.error}</p>}
          {e.findings.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {e.findings.map((f, j) => (
                <Badge key={j} variant="outline" className="font-normal" title={f.detail}>
                  <span className="text-muted-foreground">{FINDING_LABEL[f.kind]}</span> {f.label}
                  {f.detail && <span className="text-muted-foreground">· {f.detail}</span>}
                </Badge>
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
