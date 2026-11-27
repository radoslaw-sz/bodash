import { z } from "zod"
import { looksLikeSecret } from "./scan"

/**
 * Live scan progress. While scanning, the agent reports what it has found so
 * far (tool `report_scan_progress` → POST /api/scan/progress); the Portal
 * shows it as a timeline. `submit_scan_result` marks the run as done.
 * Progress is informational only — the ScanResult stays the source of truth.
 */

/** Steps of the scan-repo prompt, in order. */
export const SCAN_STEPS = ["repo", "apps", "deploy", "integrations", "proposals"] as const
export const ScanStepSchema = z.enum(SCAN_STEPS)
export type ScanStep = z.infer<typeof ScanStepSchema>

export const SCAN_STEP_LABELS: Record<ScanStep, string> = {
  repo: "Repository",
  apps: "Apps",
  deploy: "Deploy targets",
  integrations: "Integrations",
  proposals: "Connector proposals",
}

export const ScanFindingSchema = z.object({
  kind: z.enum(["app", "deployTarget", "integration", "proposal", "note"]),
  label: z.string().min(1).max(200).describe("Short name, e.g. 'apps/web (Next.js)', 'vercel', 'jira'"),
  detail: z.string().max(500).optional().describe("Where / why, e.g. 'vercel.json, CI job deploy'. Never secret values."),
})
export type ScanFinding = z.infer<typeof ScanFindingSchema>

export const ScanProgressEventSchema = z.object({
  repoId: z.string().min(1).describe("Same repo.id you will submit in the ScanResult (host/owner/name)"),
  repoName: z.string().optional(),
  step: ScanStepSchema.describe(`Scan step just finished (or in progress): ${SCAN_STEPS.join(" → ")}`),
  message: z.string().min(1).max(500).describe("One sentence on what you did / found in this step"),
  findings: z.array(ScanFindingSchema).max(50).default([]).describe("New things found in this step (not repeated from earlier steps)"),
  error: z.string().max(500).optional().describe("Set only when the scan is aborted — marks the run as failed"),
})
export type ScanProgressEvent = z.infer<typeof ScanProgressEventSchema>
export type ScanProgressEventInput = z.input<typeof ScanProgressEventSchema>

export const ScanProgressSchema = z.object({
  repoId: z.string(),
  repoName: z.string().optional(),
  status: z.enum(["running", "done", "failed"]),
  startedAt: z.string(),
  updatedAt: z.string(),
  /** Set by the Portal when the ScanResult is accepted. */
  summary: z.string().optional(),
  events: z.array(
    ScanProgressEventSchema.omit({ repoId: true, repoName: true }).extend({
      at: z.string(),
    }),
  ),
})
export type ScanProgress = z.infer<typeof ScanProgressSchema>

/** A running scan with no update for this long is shown as stalled. */
export const SCAN_STALL_MS = 10 * 60_000

export function progressState(p: ScanProgress, now = Date.now()): ScanProgress["status"] | "stalled" {
  return p.status === "running" && now - Date.parse(p.updatedAt) > SCAN_STALL_MS ? "stalled" : p.status
}

/** Secret check for progress events — same rules as for ScanResult. */
export function checkProgressEvent(e: ScanProgressEvent): string[] {
  const errors: string[] = []
  const check = (where: string, value: string | undefined) => {
    const reason = value && looksLikeSecret(value)
    if (reason) errors.push(`${where}: looks like a secret (${reason}). Report names and paths only, never values.`)
  }
  check("message", e.message)
  check("error", e.error)
  e.findings.forEach((f, i) => check(`findings.${i}`, `${f.label} ${f.detail ?? ""}`))
  return errors
}
