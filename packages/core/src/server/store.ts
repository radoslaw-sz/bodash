import { existsSync } from "node:fs"
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { z } from "zod"
import { ScanProgressSchema, type ScanProgress } from "../progress"
import { repoSlug, SCAN_SCHEMA_VERSION, ScanResultSchema, type ScanResult } from "../scan"
import { DashboardSchema, type Dashboard } from "../dashboard"
import { migrateViewInput, ViewSpecSchema, type ViewSpec } from "../view"
import { ConnectionSchema, defaultConnectionId, type Connection } from "../connection"
import {
  createMutex,
  emptyPortalState,
  finishedProgress,
  nextProgress,
  PortalStateSchema,
  withDismissed,
  withoutConnection,
  withRepoConnection,
  type PortalState,
  type PortalStore,
} from "../store"
import { createFileSandboxBlockStore } from "./sandbox-store"

/**
 * File-based `PortalStore` (JSON in `.bodash/`): the local, single-instance
 * Portal. Writes of one file are serialized in this process and atomic on
 * disk; a second Portal process on the same directory is not coordinated
 * (deployments with several instances use Postgres).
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

async function readJson<T>(dir: string, file: string, schema: z.ZodType<T>, fallback: T): Promise<T> {
  try {
    const raw = await readFile(path.join(dir, file), "utf8")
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

async function writeJson(dir: string, file: string, value: unknown, mode?: number): Promise<void> {
  await writeFileAtomic(path.join(dir, file), JSON.stringify(value, null, 2) + "\n", mode)
}

async function readRaw(dir: string, file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path.join(dir, file), "utf8"))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw err
  }
}

/** 3: the per-entity blocks (stat-card, commit-list, …) became generic ones — `migrateBlock`. */
export const VIEWS_VERSION = 3
export const CONFIG_VERSION = 2

const ViewsFileSchema = z.object({ version: z.number().optional(), views: z.array(z.preprocess(migrateViewInput, ViewSpecSchema)) })
const ConfigSchema = z.object({ version: z.literal(CONFIG_VERSION), connections: z.array(ConnectionSchema) })
type Config = z.infer<typeof ConfigSchema>
/** v1: `{ connectors: { <id>: { credentials } } }` — one connection per provider. */
const ConfigV1Schema = z.object({ connectors: z.record(z.string(), z.object({ credentials: z.record(z.string(), z.string()) })) })

const SCANS_DIR = "scans"
const PROGRESS_DIR = "progress"

/** The file store on a directory (default: `BODASH_DATA_DIR` or `<workspace>/.bodash`, read on every call). */
export function createFileStore(dirOf: () => string = dataDir): PortalStore {
  const lock = { views: createMutex(), dashboard: createMutex(), state: createMutex(), config: createMutex(), progress: createMutex() }
  const json = <T>(file: string, schema: z.ZodType<T>, fallback: T) => readJson(dirOf(), file, schema, fallback)
  const write = (file: string, value: unknown, mode?: number) => writeJson(dirOf(), file, value, mode)

  // ---- views: migrated on read; an older file is rewritten once at the current version, after a copy (`views.v<N>.json`, kept if present)
  async function readViews(): Promise<ViewSpec[]> {
    const raw = await readRaw(dirOf(), "views.json")
    if (raw === undefined) return []
    const { version, views } = ViewsFileSchema.parse(raw)
    if (version !== VIEWS_VERSION) {
      const backup = path.join(dirOf(), `views.v${version ?? 1}.json`)
      if (!existsSync(backup)) await writeFileAtomic(backup, JSON.stringify(raw, null, 2) + "\n")
      await writeViews(views)
    }
    return views
  }
  const writeViews = (views: ViewSpec[]) => write("views.json", { version: VIEWS_VERSION, views })

  // ---- dashboard
  const readDashboard = () => json("dashboard.json", DashboardSchema.nullable(), null)
  const writeDashboard = async (input: Dashboard) => {
    const dashboard = DashboardSchema.parse(input)
    await write("dashboard.json", dashboard)
    return dashboard
  }

  // ---- scans (one file per repo); a legacy single scan.json is migrated once
  const scanFile = (repoId: string) => path.join(SCANS_DIR, `${repoSlug(repoId)}.json`)
  async function writeScan(input: unknown): Promise<ScanResult> {
    const scan = ScanResultSchema.parse(input)
    scan.scannedAt ??= new Date().toISOString()
    await write(scanFile(scan.repo.id), scan)
    return scan
  }
  async function migrateLegacyScan(): Promise<void> {
    const legacy = path.join(dirOf(), "scan.json")
    if (!existsSync(legacy)) return
    try {
      const raw = JSON.parse(await readFile(legacy, "utf8")) as Record<string, unknown> & { repo?: Record<string, unknown> }
      // v1 → v2: repo.id was missing, apps had a single deployTarget, evidence was string[].
      const repo = raw.repo ?? {}
      await writeScan({
        ...raw,
        schemaVersion: SCAN_SCHEMA_VERSION,
        repo: { ...repo, id: repo.id ?? repo.name ?? "legacy" },
        apps: ((raw.apps as Record<string, unknown>[] | undefined) ?? []).map(({ deployTarget, ...a }) => ({ ...a, deployTargets: deployTarget ? [deployTarget] : [] })),
        integrations: ((raw.integrations as Record<string, unknown>[] | undefined) ?? []).map((i) => ({
          category: "other",
          ...i,
          evidence: ((i.evidence as unknown[]) ?? []).map((e) => (typeof e === "string" ? { path: e } : e)),
        })),
      })
    } catch {
      // Unreadable legacy file — drop it, a rescan is cheap.
    }
    await rm(legacy, { force: true })
  }
  async function listDir<T>(sub: string, schema: z.ZodType<T>): Promise<T[]> {
    const dir = path.join(dirOf(), sub)
    if (!existsSync(dir)) return []
    const files = (await readdir(dir)).filter((f) => f.endsWith(".json"))
    const all: (T | null)[] = await Promise.all(files.map((f) => json<T | null>(path.join(sub, f), schema.nullable(), null)))
    return all.filter((x): x is T => x !== null)
  }

  // ---- progress (one file per repo, last run only)
  const progressFile = (repoId: string) => path.join(PROGRESS_DIR, `${repoSlug(repoId)}.json`)
  const readProgress = (repoId: string) => json(progressFile(repoId), ScanProgressSchema.nullable(), null)

  // ---- state
  const readState = () => json("state.json", PortalStateSchema, emptyPortalState())
  const changeState = (fn: (s: PortalState) => PortalState | undefined) =>
    lock.state(async () => {
      const next = fn(await readState())
      if (next) await write("state.json", next)
    })

  // ---- connections (config.json, owner-only): migrated on read; a migration copies the old file to `config.v<N>.json` and rewrites it
  async function readConfig(): Promise<Config> {
    const raw = await readRaw(dirOf(), "config.json")
    if (raw === undefined) return { version: CONFIG_VERSION, connections: [] }
    if ((raw as { version?: unknown }).version === CONFIG_VERSION) return ConfigSchema.parse(raw)
    const v1 = ConfigV1Schema.parse(raw)
    const config: Config = {
      version: CONFIG_VERSION,
      connections: Object.entries(v1.connectors).map(([connector, { credentials }]) => ({ id: defaultConnectionId(connector), connector, credentials })),
    }
    const backup = path.join(dirOf(), "config.v1.json")
    if (!existsSync(backup)) await writeFileAtomic(backup, JSON.stringify(raw, null, 2) + "\n", SECRET_MODE)
    await write("config.json", config, SECRET_MODE)
    return config
  }

  return {
    views: {
      list: () => lock.views(readViews),
      get: async (id) => (await lock.views(readViews)).find((v) => v.id === id),
      create: (input) =>
        lock.views(async () => {
          const views = await readViews()
          const view = ViewSpecSchema.parse(migrateViewInput({ ...input, updatedAt: new Date().toISOString() }))
          if (views.some((v) => v.id === view.id)) return undefined
          await writeViews([...views, view])
          return view
        }),
      save: (input) =>
        lock.views(async () => {
          const view = ViewSpecSchema.parse(migrateViewInput({ ...input, updatedAt: new Date().toISOString() }))
          const views = await readViews()
          const idx = views.findIndex((v) => v.id === view.id)
          if (idx >= 0) views[idx] = view
          else views.push(view)
          await writeViews(views)
          return view
        }),
      delete: (id) =>
        lock.views(async () => {
          const views = await readViews()
          const next = views.filter((v) => v.id !== id)
          if (next.length === views.length) return false
          await writeViews(next)
          return true
        }),
    },
    dashboard: {
      get: readDashboard,
      save: (input) => lock.dashboard(() => writeDashboard(input)),
      update: (fn) => lock.dashboard(async () => writeDashboard(await fn(await readDashboard()))),
    },
    scans: {
      async list() {
        await migrateLegacyScan()
        return (await listDir(SCANS_DIR, ScanResultSchema)).sort((a, b) => (b.scannedAt ?? "").localeCompare(a.scannedAt ?? ""))
      },
      async get(repoId) {
        await migrateLegacyScan()
        return json(scanFile(repoId), ScanResultSchema.nullable(), null)
      },
      save: writeScan,
      async delete(repoId) {
        const file = path.join(dirOf(), scanFile(repoId))
        if (!existsSync(file)) return false
        await rm(file)
        return true
      },
    },
    progress: {
      get: readProgress,
      list: async () => (await listDir(PROGRESS_DIR, ScanProgressSchema)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      append: (event) =>
        lock.progress(async () => {
          const progress = nextProgress(await readProgress(event.repoId), event)
          await write(progressFile(event.repoId), progress)
          return progress
        }),
      finish: (repoId, repoName, message) =>
        lock.progress(async () => {
          const done = finishedProgress(await readProgress(repoId), repoName, message)
          if (done) await write(progressFile(repoId), done satisfies ScanProgress)
        }),
      delete: (repoId) => lock.progress(() => rm(path.join(dirOf(), progressFile(repoId)), { force: true })),
    },
    state: {
      get: readState,
      setRepoConnection: (repoId, connectorId, connectionId) => changeState((s) => withRepoConnection(s, repoId, connectorId, connectionId)),
      setOnboardingSkipped: (skipped) => changeState((s) => ({ ...s, onboardingSkipped: skipped })),
      setDismissed: (kind, id, dismissed) => changeState((s) => withDismissed(s, kind, id, dismissed)),
      forgetConnection: (connectionId) => changeState((s) => withoutConnection(s, connectionId)),
    },
    connections: {
      list: async (connectorId) => {
        const { connections } = await lock.config(readConfig)
        return connectorId ? connections.filter((c) => c.connector === connectorId) : connections
      },
      get: async (id) => (await lock.config(readConfig)).connections.find((c) => c.id === id),
      save: (input) =>
        lock.config(async () => {
          const connection = ConnectionSchema.parse(input)
          const config = await readConfig()
          const idx = config.connections.findIndex((c) => c.id === connection.id)
          if (idx >= 0) config.connections[idx] = connection
          else config.connections.push(connection)
          await write("config.json", config, SECRET_MODE)
          return connection
        }),
      delete: (id) =>
        lock.config(async () => {
          const config = await readConfig()
          config.connections = config.connections.filter((c) => c.id !== id)
          await write("config.json", config, SECRET_MODE)
        }),
      configuredConnectorIds: async () => new Set((await lock.config(readConfig)).connections.map((c) => c.connector)),
    },
    sandboxBlocks: createFileSandboxBlockStore(() => path.join(dirOf(), "blocks")),
  }
}

// ---- module functions (the default store) — kept until the Portal uses PortalStore everywhere --------------------------

let defaultStore: PortalStore | undefined
const fs = () => (defaultStore ??= createFileStore())

export type { DismissKind } from "../store"
import type { DismissKind } from "../store"
export const hasViewsFile = async () => existsSync(path.join(dataDir(), "views.json"))
export const listViews = () => fs().views.list()
export const getView = (id: string) => fs().views.get(id)
export const saveView = (input: Parameters<PortalStore["views"]["save"]>[0]) => fs().views.save(input)
export async function deleteView(id: string): Promise<boolean> {
  const removed = await fs().views.delete(id)
  const dashboard = await fs().dashboard.get()
  if (dashboard?.items.some((i) => i.viewId === id)) await fs().dashboard.save({ items: dashboard.items.filter((i) => i.viewId !== id) })
  return removed
}
export const getDashboard = () => fs().dashboard.get()
export const saveDashboard = (input: Dashboard) => fs().dashboard.save(input)
export const listScans = () => fs().scans.list()
export const getScan = (repoId: string) => fs().scans.get(repoId)
export const saveScan = (input: unknown) => fs().scans.save(input)
export const deleteScan = (repoId: string) => fs().scans.delete(repoId)
export const getProgress = (repoId: string) => fs().progress.get(repoId)
export const listProgress = () => fs().progress.list()
export const appendProgress = (event: Parameters<PortalStore["progress"]["append"]>[0]) => fs().progress.append(event)
export const finishProgress = (repoId: string, repoName: string, message: string) => fs().progress.finish(repoId, repoName, message)
export const deleteProgress = (repoId: string) => fs().progress.delete(repoId)
export const getState = () => fs().state.get()
export const setRepoConnection = (repoId: string, connectorId: string, connectionId: string | undefined) => fs().state.setRepoConnection(repoId, connectorId, connectionId)
export const setOnboardingSkipped = (skipped: boolean) => fs().state.setOnboardingSkipped(skipped)
export const setDismissed = (kind: DismissKind, id: string, dismissed: boolean) => fs().state.setDismissed(kind, id, dismissed)
export const listConnections = (connectorId?: string) => fs().connections.list(connectorId)
export const getConnection = (id: string) => fs().connections.get(id)
export const saveConnection = (input: Connection) => fs().connections.save(input)
export async function deleteConnection(id: string): Promise<void> {
  await fs().connections.delete(id)
  await fs().state.forgetConnection(id)
}
export const getCredentials = async (connectorId: string) => (await getConnection(defaultConnectionId(connectorId)))?.credentials
export const setCredentials = async (connectorId: string, credentials: Record<string, string>) => {
  await saveConnection({ id: defaultConnectionId(connectorId), connector: connectorId, credentials })
}
export const configuredConnectorIds = () => fs().connections.configuredConnectorIds()
