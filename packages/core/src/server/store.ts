import { existsSync } from "node:fs"
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { z } from "zod"
import type { Credentials } from "../connector"
import { ScanProgressSchema, type ScanProgress, type ScanProgressEvent } from "../progress"
import { repoSlug, SCAN_SCHEMA_VERSION, ScanResultSchema, type ScanResult } from "../scan"
import { DashboardSchema, type Dashboard } from "../dashboard"
import { migrateViewInput, ViewSpecSchema, type ViewSpec, type ViewSpecInput } from "../view"
import { ConnectionSchema, defaultConnectionId, type Connection } from "../connection"

/**
 * File-based store (JSON in `.bodash/`). Good enough for a local,
 * single-user portal; can be swapped for a DB behind the same functions.
 *
 *   views.json   — { version, views: ViewSpec[] }
 *   dashboard.json — cards (short versions of views) and their grid positions
 *   scans/<repo>.json — last ScanResult per repo (discovery)
 *   progress/<repo>.json — live progress of the last scan run per repo
 *   state.json   — dismissed suggestions (integrations, view templates), onboarding skipped
 *   config.json  — { version, connections: Connection[] } with credentials (gitignored!);
 *                  config.v<N>.json = copy taken when a migration changed its version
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

let tmpCounter = 0

/** Files holding credentials: owner-only, whatever mode they had before. */
const SECRET_MODE = 0o600

/**
 * Atomic write: a temporary file in the same directory, then `rename` over
 * the target — a crash or a second Portal process never leaves a half-written
 * file. Keeps the target's mode (default 0644); `mode` forces one.
 */
export async function writeFileAtomic(target: string, content: string, mode?: number): Promise<void> {
  await mkdir(path.dirname(target), { recursive: true })
  const prev = await stat(target).then((s) => s.mode & 0o777, () => undefined)
  const tmp = `${target}.${process.pid}.${++tmpCounter}.tmp`
  try {
    await writeFile(tmp, content, { mode: mode ?? prev ?? 0o644 })
    await chmod(tmp, mode ?? prev ?? 0o644) // writeFile's mode is masked by the umask
    await rename(tmp, target)
  } catch (err) {
    await rm(tmp, { force: true })
    throw err
  }
}

async function writeJson(file: string, value: unknown, mode?: number): Promise<void> {
  await writeFileAtomic(path.join(dataDir(), file), JSON.stringify(value, null, 2) + "\n", mode)
}

// ---- views ---------------------------------------------------------------

/** 3: the per-entity blocks (stat-card, commit-list, …) became generic ones — `migrateBlock`. */
export const VIEWS_VERSION = 3

const ViewsFileSchema = z.object({ version: z.number().optional(), views: z.array(z.preprocess(migrateViewInput, ViewSpecSchema)) })

async function readRaw(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path.join(dataDir(), file), "utf8"))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw err
  }
}

export async function hasViewsFile(): Promise<boolean> {
  return existsSync(path.join(dataDir(), "views.json"))
}

/**
 * Views, migrated on read; an older file is rewritten once at the current
 * version, after a copy of the old one (`views.v<N>.json`, kept if present).
 */
export async function listViews(): Promise<ViewSpec[]> {
  const raw = await readRaw("views.json")
  if (raw === undefined) return []
  const { version, views } = ViewsFileSchema.parse(raw)
  if (version !== VIEWS_VERSION) {
    const backup = path.join(dataDir(), `views.v${version ?? 1}.json`)
    if (!existsSync(backup)) await writeFileAtomic(backup, JSON.stringify(raw, null, 2) + "\n")
    await writeViews(views)
  }
  return views
}

const writeViews = (views: ViewSpec[]) => writeJson("views.json", { version: VIEWS_VERSION, views })

export async function getView(id: string): Promise<ViewSpec | undefined> {
  return (await listViews()).find((v) => v.id === id)
}

export async function saveView(input: ViewSpecInput): Promise<ViewSpec> {
  const view = ViewSpecSchema.parse({ ...input, updatedAt: new Date().toISOString() })
  const views = await listViews()
  const idx = views.findIndex((v) => v.id === view.id)
  if (idx >= 0) views[idx] = view
  else views.push(view)
  await writeViews(views)
  return view
}

export async function deleteView(id: string): Promise<boolean> {
  const views = await listViews()
  const next = views.filter((v) => v.id !== id)
  await writeViews(next)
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
  /** Which connection reads a repository, per connector — only where the user picked one (repoId → connector → connection id). */
  repoConnections: z.record(z.string(), z.record(z.string(), z.string())).default({}),
})
type State = z.infer<typeof StateSchema>

export async function getState(): Promise<State> {
  return readJson("state.json", StateSchema, { dismissed: { integrations: [], views: [] }, onboardingSkipped: false, repoConnections: {} })
}

/** Pick the connection that reads a repository for one connector; `undefined` = back to the default choice. */
export async function setRepoConnection(repoId: string, connectorId: string, connectionId: string | undefined): Promise<void> {
  const state = await getState()
  const forRepo = { ...state.repoConnections[repoId] }
  if (connectionId) forRepo[connectorId] = connectionId
  else delete forRepo[connectorId]
  if (Object.keys(forRepo).length) state.repoConnections[repoId] = forRepo
  else delete state.repoConnections[repoId]
  await writeJson("state.json", state)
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

// ---- connections (config.json) ------------------------------------------------

export const CONFIG_VERSION = 2

const ConfigSchema = z.object({ version: z.literal(CONFIG_VERSION), connections: z.array(ConnectionSchema) })
type Config = z.infer<typeof ConfigSchema>

/** v1: `{ connectors: { <id>: { credentials } } }` — one connection per provider. */
const ConfigV1Schema = z.object({ connectors: z.record(z.string(), z.object({ credentials: z.record(z.string(), z.string()) })) })

/**
 * Connections, migrated on read. A migration copies the old file to
 * `config.v<N>.json` (only when the version changes — it holds credentials)
 * and rewrites it at the current version.
 */
async function readConfig(): Promise<Config> {
  const raw = await readRaw("config.json")
  if (raw === undefined) return { version: CONFIG_VERSION, connections: [] }
  if ((raw as { version?: unknown }).version === CONFIG_VERSION) return ConfigSchema.parse(raw)
  const v1 = ConfigV1Schema.parse(raw)
  const config: Config = {
    version: CONFIG_VERSION,
    connections: Object.entries(v1.connectors).map(([connector, { credentials }]) => ({ id: defaultConnectionId(connector), connector, credentials })),
  }
  const backup = path.join(dataDir(), "config.v1.json")
  if (!existsSync(backup)) await writeFileAtomic(backup, JSON.stringify(raw, null, 2) + "\n", SECRET_MODE)
  await writeJson("config.json", config, SECRET_MODE)
  return config
}

export async function listConnections(connectorId?: string): Promise<Connection[]> {
  const { connections } = await readConfig()
  return connectorId ? connections.filter((c) => c.connector === connectorId) : connections
}

export async function getConnection(id: string): Promise<Connection | undefined> {
  return (await readConfig()).connections.find((c) => c.id === id)
}

/** Add or replace a connection (by id). */
export async function saveConnection(input: Connection): Promise<Connection> {
  const connection = ConnectionSchema.parse(input)
  const config = await readConfig()
  const idx = config.connections.findIndex((c) => c.id === connection.id)
  if (idx >= 0) config.connections[idx] = connection
  else config.connections.push(connection)
  await writeJson("config.json", config, SECRET_MODE)
  return connection
}

/** Remove a connection; repositories that used it fall back to the connector's remaining one. */
export async function deleteConnection(id: string): Promise<void> {
  const config = await readConfig()
  config.connections = config.connections.filter((c) => c.id !== id)
  await writeJson("config.json", config, SECRET_MODE)
  const state = await getState()
  let changed = false
  for (const [repoId, picks] of Object.entries(state.repoConnections))
    for (const [connector, conn] of Object.entries(picks))
      if (conn === id) {
        delete picks[connector]
        if (!Object.keys(picks).length) delete state.repoConnections[repoId]
        changed = true
      }
  if (changed) await writeJson("state.json", state)
}

/** Credentials of a connector's default connection — the only one the Portal creates for now. */
export async function getCredentials(connectorId: string): Promise<Credentials | undefined> {
  return (await getConnection(defaultConnectionId(connectorId)))?.credentials
}

export async function setCredentials(connectorId: string, credentials: Credentials): Promise<void> {
  await saveConnection({ id: defaultConnectionId(connectorId), connector: connectorId, credentials })
}

/** Connectors with at least one connection. */
export async function configuredConnectorIds(): Promise<Set<string>> {
  return new Set((await readConfig()).connections.map((c) => c.connector))
}
