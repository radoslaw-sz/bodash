import { existsSync } from "node:fs"
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { z } from "zod"
import type { Credentials } from "../connector"
import { ScanProgressSchema, type ScanProgress, type ScanProgressEvent } from "../progress"
import { repoSlug, SCAN_SCHEMA_VERSION, ScanResultSchema, type ScanResult } from "../scan"
import { DashboardSchema, type Dashboard } from "../dashboard"
import { ViewSpecSchema, type ViewSpec, type ViewSpecInput } from "../view"

/**
 * File-based store (JSON in `.bodash/`). Good enough for a local,
 * single-user portal; can be swapped for a DB behind the same functions.
 *
 *   views.json   — ViewSpec[]
 *   dashboard.json — cards (short versions of views) and their grid positions
 *   scans/<repo>.json — last ScanResult per repo (discovery)
 *   progress/<repo>.json — live progress of the last scan run per repo
 *   state.json   — dismissed suggestions (integrations, view templates), onboarding skipped
 *   config.json  — connector credentials (gitignored!)
 */

export function findWorkspaceRoot(start: string = process.cwd()): string {
  let dir = start
  while (true) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return start
    dir = parent
  }
}

export function dataDir(): string {
  return process.env.BODASH_DATA_DIR ?? path.join(findWorkspaceRoot(process.cwd()), ".bodash")
}

async function readJson<T>(file: string, schema: z.ZodType<T>, fallback: T): Promise<T> {
  try {
    const raw = await readFile(path.join(dataDir(), file), "utf8")
    return schema.parse(JSON.parse(raw))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return fallback
    throw err
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  const target = path.join(dataDir(), file)
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, JSON.stringify(value, null, 2) + "\n")
}

// ---- views ---------------------------------------------------------------

/** Views saved with the short-lived `binding: { repo, env }` → `scope: { repos: [repo] }` (env dropped). */
function migrateView(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || !("binding" in raw)) return raw
  const { binding, ...rest } = raw as { binding?: { repo?: string }; scope?: unknown }
  return binding?.repo && !rest.scope ? { ...rest, scope: { repos: [binding.repo] } } : rest
}

const ViewsFileSchema = z.object({ views: z.array(z.preprocess(migrateView, ViewSpecSchema)) })

export async function hasViewsFile(): Promise<boolean> {
  return existsSync(path.join(dataDir(), "views.json"))
}

export async function listViews(): Promise<ViewSpec[]> {
  return (await readJson("views.json", ViewsFileSchema, { views: [] })).views
}

export async function getView(id: string): Promise<ViewSpec | undefined> {
  return (await listViews()).find((v) => v.id === id)
}

export async function saveView(input: ViewSpecInput): Promise<ViewSpec> {
  const view = ViewSpecSchema.parse({ ...input, updatedAt: new Date().toISOString() })
  const views = await listViews()
  const idx = views.findIndex((v) => v.id === view.id)
  if (idx >= 0) views[idx] = view
  else views.push(view)
  await writeJson("views.json", { views })
  return view
}

export async function deleteView(id: string): Promise<boolean> {
  const views = await listViews()
  const next = views.filter((v) => v.id !== id)
  await writeJson("views.json", { views: next })
  const dashboard = await getDashboard()
  if (dashboard?.items.some((i) => i.viewId === id)) await saveDashboard({ items: dashboard.items.filter((i) => i.viewId !== id) })
  return next.length !== views.length
}

// ---- dashboard -------------------------------------------------------------------

/** Card layout of the main dashboard; `null` until it was saved once (the gateway then starts with every view's card). */
export async function getDashboard(): Promise<Dashboard | null> {
  return readJson("dashboard.json", DashboardSchema.nullable(), null)
}

export async function saveDashboard(input: Dashboard): Promise<Dashboard> {
  const dashboard = DashboardSchema.parse(input)
  await writeJson("dashboard.json", dashboard)
  return dashboard
}

// ---- scans (one file per repo) ----------------------------------------------

const SCANS_DIR = "scans"

async function migrateLegacyScan(): Promise<void> {
  const legacy = path.join(dataDir(), "scan.json")
  if (!existsSync(legacy)) return
  try {
    const raw = JSON.parse(await readFile(legacy, "utf8")) as Record<string, unknown> & { repo?: Record<string, unknown> }
    // v1 → v2: repo.id was missing, apps had a single deployTarget, evidence was string[].
    const repo = raw.repo ?? {}
    const v2 = {
      ...raw,
      schemaVersion: SCAN_SCHEMA_VERSION,
      repo: { ...repo, id: repo.id ?? repo.name ?? "legacy" },
      apps: ((raw.apps as Record<string, unknown>[] | undefined) ?? []).map(({ deployTarget, ...a }) => ({
        ...a,
        deployTargets: deployTarget ? [deployTarget] : [],
      })),
      integrations: ((raw.integrations as Record<string, unknown>[] | undefined) ?? []).map((i) => ({
        category: "other",
        ...i,
        evidence: ((i.evidence as unknown[]) ?? []).map((e) => (typeof e === "string" ? { path: e } : e)),
      })),
    }
    await saveScan(v2)
  } catch {
    // Unreadable legacy file — drop it, a rescan is cheap.
  }
  await rm(legacy, { force: true })
}

export async function listScans(): Promise<ScanResult[]> {
  await migrateLegacyScan()
  const dir = path.join(dataDir(), SCANS_DIR)
  if (!existsSync(dir)) return []
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json"))
  const scans = await Promise.all(files.map((f) => readJson(path.join(SCANS_DIR, f), ScanResultSchema.nullable(), null)))
  return scans
    .filter((s): s is ScanResult => s !== null)
    .sort((a, b) => (b.scannedAt ?? "").localeCompare(a.scannedAt ?? ""))
}

export async function getScan(repoId: string): Promise<ScanResult | null> {
  await migrateLegacyScan()
  return readJson(path.join(SCANS_DIR, `${repoSlug(repoId)}.json`), ScanResultSchema.nullable(), null)
}

/** Upsert by repo id. Validates against the schema; does not run checkScan (the gateway does). */
export async function saveScan(input: unknown): Promise<ScanResult> {
  const scan = ScanResultSchema.parse(input)
  scan.scannedAt ??= new Date().toISOString()
  await writeJson(path.join(SCANS_DIR, `${repoSlug(scan.repo.id)}.json`), scan)
  return scan
}

export async function deleteScan(repoId: string): Promise<boolean> {
  const file = path.join(dataDir(), SCANS_DIR, `${repoSlug(repoId)}.json`)
  if (!existsSync(file)) return false
  await rm(file)
  return true
}

// ---- scan progress (one file per repo, last run only) -----------------------

const PROGRESS_DIR = "progress"
/** A new event after this much silence starts a new run instead of appending. */
const RUN_RESET_MS = 15 * 60_000

const progressFile = (repoId: string) => path.join(PROGRESS_DIR, `${repoSlug(repoId)}.json`)

export async function getProgress(repoId: string): Promise<ScanProgress | null> {
  return readJson(progressFile(repoId), ScanProgressSchema.nullable(), null)
}

export async function listProgress(): Promise<ScanProgress[]> {
  const dir = path.join(dataDir(), PROGRESS_DIR)
  if (!existsSync(dir)) return []
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json"))
  const all = await Promise.all(files.map((f) => readJson(path.join(PROGRESS_DIR, f), ScanProgressSchema.nullable(), null)))
  return all.filter((p): p is ScanProgress => p !== null).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** Append an event; starts a fresh run when the previous one finished or went quiet. */
export async function appendProgress(event: ScanProgressEvent): Promise<ScanProgress> {
  const now = new Date().toISOString()
  const prev = await getProgress(event.repoId)
  const continues = prev && prev.status === "running" && Date.now() - Date.parse(prev.updatedAt) < RUN_RESET_MS
  const { repoId, repoName, ...rest } = event
  const progress: ScanProgress = continues
    ? { ...prev, repoName: repoName ?? prev.repoName, updatedAt: now, events: [...prev.events, { ...rest, at: now }] }
    : { repoId, repoName, status: "running", startedAt: now, updatedAt: now, events: [{ ...rest, at: now }] }
  if (event.error) progress.status = "failed"
  await writeJson(progressFile(repoId), progress)
  return progress
}

/** Called when the ScanResult is accepted. No-op when the agent never reported progress. */
export async function finishProgress(repoId: string, repoName: string, message: string): Promise<void> {
  const prev = await getProgress(repoId)
  if (!prev || prev.status !== "running") return
  const now = new Date().toISOString()
  await writeJson(progressFile(repoId), { ...prev, repoName: prev.repoName ?? repoName, status: "done", updatedAt: now, summary: message } satisfies ScanProgress)
}

export async function deleteProgress(repoId: string): Promise<void> {
  await rm(path.join(dataDir(), progressFile(repoId)), { force: true })
}

// ---- dismissed suggestions ----------------------------------------------------

export type DismissKind = "integrations" | "views"

const StateSchema = z.object({
  dismissed: z.object({ integrations: z.array(z.string()).default([]), views: z.array(z.string()).default([]) }).default({ integrations: [], views: [] }),
  /** Set when the user skipped the first-run screen without scanning a repository. */
  onboardingSkipped: z.boolean().default(false),
})
type State = z.infer<typeof StateSchema>

export async function getState(): Promise<State> {
  return readJson("state.json", StateSchema, { dismissed: { integrations: [], views: [] }, onboardingSkipped: false })
}

export async function setOnboardingSkipped(skipped: boolean): Promise<void> {
  await writeJson("state.json", { ...(await getState()), onboardingSkipped: skipped })
}

export async function setDismissed(kind: DismissKind, id: string, dismissed: boolean): Promise<void> {
  const state = await getState()
  const ids = new Set(state.dismissed[kind])
  if (dismissed) ids.add(id)
  else ids.delete(id)
  state.dismissed[kind] = [...ids].sort()
  await writeJson("state.json", state)
}

// ---- connector config ------------------------------------------------------

const ConfigSchema = z.object({
  connectors: z.record(z.string(), z.object({ credentials: z.record(z.string(), z.string()) })),
})
type Config = z.infer<typeof ConfigSchema>

async function readConfig(): Promise<Config> {
  return readJson("config.json", ConfigSchema, { connectors: {} })
}

export async function getCredentials(connectorId: string): Promise<Credentials | undefined> {
  return (await readConfig()).connectors[connectorId]?.credentials
}

export async function setCredentials(connectorId: string, credentials: Credentials): Promise<void> {
  const config = await readConfig()
  config.connectors[connectorId] = { credentials }
  await writeJson("config.json", config)
}

export async function configuredConnectorIds(): Promise<Set<string>> {
  return new Set(Object.keys((await readConfig()).connectors))
}
