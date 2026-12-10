import { z } from "zod"
import type { Connection } from "./connection"
import type { Dashboard } from "./dashboard"
import type { ScanProgress, ScanProgressEvent } from "./progress"
import type { SandboxBlockStore } from "./sandbox"
import type { ScanResult } from "./scan"
import type { BlockMigrations, ViewSpec, ViewSpecInput } from "./view"

/**
 * Where the Portal keeps its data, as an interface: files in `.bodash/`
 * locally, memory for the public demo and tests, Postgres on deployments with
 * several instances (`@bodash/store-postgres`). The Portal picks one in
 * `apps/portal/lib/store.ts` and uses nothing else. Rules shared by every
 * implementation (when a scan run restarts, how state changes) live here as
 * pure functions; implementations only keep data. Design: docs/STORE.md.
 *
 * Consistency across instances: `dashboard.update`, `progress.append` and
 * sandbox block versions are atomic; a view is saved as a whole (the last
 * write of the same view wins), and `views.create` refuses an existing id.
 */

/** A store (or one part of it) refused a write: the public demo, connections managed by env. HTTP status 403. */
export class StoreReadOnlyError extends Error {
  readonly status = 403
  constructor(message = "This data is read-only here.") {
    super(message)
    this.name = "StoreReadOnlyError"
  }
}

/** Who made and last changed a view: user ids (or the instance password's id), kept beside the view, never inside it. */
export interface ViewAuthors {
  createdBy: string | null
  updatedBy: string | null
}

export interface ViewStore {
  list(): Promise<ViewSpec[]>
  get(id: string): Promise<ViewSpec | undefined>
  /** Saves a new view; `undefined` when the id is taken (nothing is written). `by` = who is saving (a user id), where the store keeps authors. */
  create(input: ViewSpecInput, by?: string): Promise<ViewSpec | undefined>
  /** Creates or replaces one view (sets `updatedAt`). */
  save(input: ViewSpecInput, by?: string): Promise<ViewSpec>
  delete(id: string): Promise<boolean>
  /** Authors per view id. Only the Postgres store keeps them (accounts need it): the others answer `{}`. */
  authors(): Promise<Record<string, ViewAuthors>>
}

export interface DashboardStore {
  /** `null` until the layout was saved once (the gateway then starts with every view's main card). */
  get(): Promise<Dashboard | null>
  save(input: Dashboard): Promise<Dashboard>
  /** Read-modify-write without lost updates: no other update runs between reading `current` and saving the result. */
  update(fn: (current: Dashboard | null) => Dashboard | Promise<Dashboard>): Promise<Dashboard>
}

export interface ScanStore {
  /** Newest scan first. */
  list(): Promise<ScanResult[]>
  get(repoId: string): Promise<ScanResult | null>
  /** Upsert by repo id; validates against the schema (sets `scannedAt` when missing). */
  save(input: unknown): Promise<ScanResult>
  delete(repoId: string): Promise<boolean>
}

export interface ProgressStore {
  get(repoId: string): Promise<ScanProgress | null>
  /** Most recently updated first. */
  list(): Promise<ScanProgress[]>
  /** Appends an event (`nextProgress`) atomically per repository. */
  append(event: ScanProgressEvent): Promise<ScanProgress>
  /** Marks a running scan as done; no-op otherwise. */
  finish(repoId: string, repoName: string, message: string): Promise<void>
  delete(repoId: string): Promise<void>
}

export type DismissKind = "integrations" | "views"

export const PortalStateSchema = z.object({
  dismissed: z.object({ integrations: z.array(z.string()).default([]), views: z.array(z.string()).default([]) }).default({ integrations: [], views: [] }),
  /** Set when the user skipped the first-run screen without scanning a repository. */
  onboardingSkipped: z.boolean().default(false),
  /** Which connection reads a repository, per connector — only where the user picked one (repoId → connector → connection id). */
  repoConnections: z.record(z.string(), z.record(z.string(), z.string())).default({}),
})
export type PortalState = z.infer<typeof PortalStateSchema>
export const emptyPortalState = (): PortalState => ({ dismissed: { integrations: [], views: [] }, onboardingSkipped: false, repoConnections: {} })

export interface StateStore {
  get(): Promise<PortalState>
  /** The connection that reads a repository for one connector; `undefined` = back to the primary one. */
  setRepoConnection(repoId: string, connectorId: string, connectionId: string | undefined): Promise<void>
  setOnboardingSkipped(skipped: boolean): Promise<void>
  setDismissed(kind: DismissKind, id: string, dismissed: boolean): Promise<void>
  /** Drops every repository's pick of a removed connection. */
  forgetConnection(connectionId: string): Promise<void>
}

export interface ConnectionStore {
  /** Set when connections cannot be changed here (e.g. "managed by BODASH_CONNECTIONS"); writes then throw `StoreReadOnlyError`. */
  readonly readOnly?: string
  list(connectorId?: string): Promise<Connection[]>
  get(id: string): Promise<Connection | undefined>
  /** Adds or replaces a connection (by id). */
  save(input: Connection): Promise<Connection>
  delete(id: string): Promise<void>
  /** Connectors with at least one connection. */
  configuredConnectorIds(): Promise<Set<string>>
}

/** Options every store implementation takes. */
export interface StoreOptions {
  /** Promoted sandbox blocks (from the block catalog): views migrate on every read and save — `migratePromoted`. */
  blocks?: BlockMigrations
}

export interface PortalStore {
  views: ViewStore
  dashboard: DashboardStore
  scans: ScanStore
  progress: ProgressStore
  state: StateStore
  connections: ConnectionStore
  sandboxBlocks: SandboxBlockStore
}

// ── Rules shared by every implementation ──────────────────────────────────

/** A new event after this much silence starts a new run instead of appending. */
export const RUN_RESET_MS = 15 * 60_000

/** Progress after one more event: appended to a running run, or a fresh run when the last one finished or went quiet. */
export function nextProgress(prev: ScanProgress | null | undefined, event: ScanProgressEvent, now: number = Date.now()): ScanProgress {
  const at = new Date(now).toISOString()
  const continues = prev && prev.status === "running" && now - Date.parse(prev.updatedAt) < RUN_RESET_MS
  const { repoId, repoName, ...rest } = event
  const next: ScanProgress = continues
    ? { ...prev, repoName: repoName ?? prev.repoName, updatedAt: at, events: [...prev.events, { ...rest, at }] }
    : { repoId, repoName, status: "running", startedAt: at, updatedAt: at, events: [{ ...rest, at }] }
  if (event.error) next.status = "failed"
  return next
}

/** A running run marked as done; `undefined` when there is nothing to finish. */
export function finishedProgress(prev: ScanProgress | null | undefined, repoName: string, message: string, now: number = Date.now()): ScanProgress | undefined {
  if (!prev || prev.status !== "running") return undefined
  return { ...prev, repoName: prev.repoName ?? repoName, status: "done", updatedAt: new Date(now).toISOString(), summary: message }
}

const cloneState = (s: PortalState): PortalState => structuredClone(s)

export function withRepoConnection(state: PortalState, repoId: string, connectorId: string, connectionId: string | undefined): PortalState {
  const next = cloneState(state)
  const forRepo = { ...next.repoConnections[repoId] }
  if (connectionId) forRepo[connectorId] = connectionId
  else delete forRepo[connectorId]
  if (Object.keys(forRepo).length) next.repoConnections[repoId] = forRepo
  else delete next.repoConnections[repoId]
  return next
}

export function withDismissed(state: PortalState, kind: DismissKind, id: string, dismissed: boolean): PortalState {
  const next = cloneState(state)
  const ids = new Set(next.dismissed[kind])
  if (dismissed) ids.add(id)
  else ids.delete(id)
  next.dismissed[kind] = [...ids].sort()
  return next
}

/** State without any pick of a connection; `undefined` when nothing changes. */
export function withoutConnection(state: PortalState, connectionId: string): PortalState | undefined {
  const next = cloneState(state)
  let changed = false
  for (const [repoId, picks] of Object.entries(next.repoConnections))
    for (const [connector, conn] of Object.entries(picks))
      if (conn === connectionId) {
        delete picks[connector]
        if (!Object.keys(picks).length) delete next.repoConnections[repoId]
        changed = true
      }
  return changed ? next : undefined
}

/** Runs async tasks one at a time (in this process) — for read-modify-write of one file or value. */
export function createMutex() {
  let tail: Promise<unknown> = Promise.resolve()
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task, task)
    tail = run.catch(() => {})
    return run
  }
}
