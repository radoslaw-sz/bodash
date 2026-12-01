import type { Credentials } from "../connector"
import { ConnectionSchema, defaultConnectionId, type Connection } from "../connection"
import { DashboardSchema, type Dashboard } from "../dashboard"
import { ScanProgressSchema, type ScanProgress, type ScanProgressEvent } from "../progress"
import { ScanResultSchema, type ScanResult } from "../scan"
import { ViewSpecSchema, type ViewSpec, type ViewSpecInput } from "../view"
import type { DismissKind } from "./store"

/**
 * Thrown when a public demo store refuses a write. The Portal turns it into
 * a refusal (server actions throw it, HTTP routes answer 403).
 */
export class DemoReadOnlyError extends Error {
  readonly status = 403
  constructor(message = "This public demo is read-only.") {
    super(message)
    this.name = "DemoReadOnlyError"
  }
}

type State = {
  dismissed: { integrations: string[]; views: string[] }
  onboardingSkipped: boolean
  repoConnections: Record<string, Record<string, string>>
}

const emptyState = (): State => ({ dismissed: { integrations: [], views: [] }, onboardingSkipped: false, repoConnections: {} })

const clone = <T>(value: T): T => (value == null ? value : structuredClone(value))

/** A new event after this much silence starts a new run instead of appending. Same window as the file store. */
const RUN_RESET_MS = 15 * 60_000

/**
 * The file store's data API, held in memory. Starts writable so a process can
 * seed it, then `lock()` makes every write throw `DemoReadOnlyError`.
 */
export function createMemoryStore() {
  let locked = false
  const refuse = () => {
    if (locked) throw new DemoReadOnlyError()
  }

  let views: ViewSpec[] = []
  let dashboard: Dashboard | null = null
  const scans = new Map<string, ScanResult>()
  const progress = new Map<string, ScanProgress>()
  let state: State = emptyState()
  let connections: Connection[] = []

  return {
    lock() {
      locked = true
    },

    async listViews(): Promise<ViewSpec[]> {
      return clone(views)
    },
    async getView(id: string): Promise<ViewSpec | undefined> {
      return clone(views.find((v) => v.id === id))
    },
    async saveView(input: ViewSpecInput): Promise<ViewSpec> {
      refuse()
      const view = ViewSpecSchema.parse({ ...input, updatedAt: new Date().toISOString() })
      const idx = views.findIndex((v) => v.id === view.id)
      if (idx >= 0) views[idx] = view
      else views.push(view)
      return clone(view)
    },
    async deleteView(id: string): Promise<boolean> {
      refuse()
      const next = views.filter((v) => v.id !== id)
      const removed = next.length !== views.length
      views = next
      if (dashboard?.items.some((i) => i.viewId === id)) dashboard = { items: dashboard.items.filter((i) => i.viewId !== id) }
      return removed
    },

    async getDashboard(): Promise<Dashboard | null> {
      return clone(dashboard)
    },
    async saveDashboard(input: Dashboard): Promise<Dashboard> {
      refuse()
      dashboard = DashboardSchema.parse(input)
      return clone(dashboard)
    },

    async listScans(): Promise<ScanResult[]> {
      return clone([...scans.values()].sort((a, b) => (b.scannedAt ?? "").localeCompare(a.scannedAt ?? "")))
    },
    async getScan(repoId: string): Promise<ScanResult | null> {
      return clone(scans.get(repoId) ?? null)
    },
    async saveScan(input: unknown): Promise<ScanResult> {
      refuse()
      const scan = ScanResultSchema.parse(input)
      scan.scannedAt ??= new Date().toISOString()
      scans.set(scan.repo.id, scan)
      return clone(scan)
    },
    async deleteScan(repoId: string): Promise<boolean> {
      refuse()
      return scans.delete(repoId)
    },

    async getProgress(repoId: string): Promise<ScanProgress | null> {
      return clone(progress.get(repoId) ?? null)
    },
    async listProgress(): Promise<ScanProgress[]> {
      return clone([...progress.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))
    },
    async appendProgress(event: ScanProgressEvent): Promise<ScanProgress> {
      refuse()
      const now = new Date().toISOString()
      const prev = progress.get(event.repoId)
      const continues = prev && prev.status === "running" && Date.now() - Date.parse(prev.updatedAt) < RUN_RESET_MS
      const { repoId, repoName, ...rest } = event
      const next: ScanProgress = continues
        ? { ...prev, repoName: repoName ?? prev.repoName, updatedAt: now, events: [...prev.events, { ...rest, at: now }] }
        : { repoId, repoName, status: "running", startedAt: now, updatedAt: now, events: [{ ...rest, at: now }] }
      if (event.error) next.status = "failed"
      const parsed = ScanProgressSchema.parse(next)
      progress.set(repoId, parsed)
      return clone(parsed)
    },
    async finishProgress(repoId: string, repoName: string, message: string): Promise<void> {
      refuse()
      const prev = progress.get(repoId)
      if (!prev || prev.status !== "running") return
      const now = new Date().toISOString()
      progress.set(repoId, ScanProgressSchema.parse({ ...prev, repoName: prev.repoName ?? repoName, status: "done", updatedAt: now, summary: message }))
    },
    async deleteProgress(repoId: string): Promise<void> {
      refuse()
      progress.delete(repoId)
    },

    async getState(): Promise<State> {
      return clone(state)
    },
    async setRepoConnection(repoId: string, connectorId: string, connectionId: string | undefined): Promise<void> {
      refuse()
      const next = clone(state)
      const forRepo = { ...next.repoConnections[repoId] }
      if (connectionId) forRepo[connectorId] = connectionId
      else delete forRepo[connectorId]
      if (Object.keys(forRepo).length) next.repoConnections[repoId] = forRepo
      else delete next.repoConnections[repoId]
      state = next
    },
    async setOnboardingSkipped(skipped: boolean): Promise<void> {
      refuse()
      state = { ...state, onboardingSkipped: skipped }
    },
    async setDismissed(kind: DismissKind, id: string, dismissed: boolean): Promise<void> {
      refuse()
      const next = clone(state)
      const ids = new Set(next.dismissed[kind])
      if (dismissed) ids.add(id)
      else ids.delete(id)
      next.dismissed[kind] = [...ids].sort()
      state = next
    },

    async listConnections(connectorId?: string): Promise<Connection[]> {
      const all = connectorId ? connections.filter((c) => c.connector === connectorId) : connections
      return clone(all)
    },
    async getConnection(id: string): Promise<Connection | undefined> {
      return clone(connections.find((c) => c.id === id))
    },
    async saveConnection(input: Connection): Promise<Connection> {
      refuse()
      const connection = ConnectionSchema.parse(input)
      const idx = connections.findIndex((c) => c.id === connection.id)
      if (idx >= 0) connections[idx] = connection
      else connections.push(connection)
      return clone(connection)
    },
    async deleteConnection(id: string): Promise<void> {
      refuse()
      connections = connections.filter((c) => c.id !== id)
      const next = clone(state)
      let changed = false
      for (const [repoId, picks] of Object.entries(next.repoConnections))
        for (const [connector, conn] of Object.entries(picks))
          if (conn === id) {
            delete picks[connector]
            if (!Object.keys(picks).length) delete next.repoConnections[repoId]
            changed = true
          }
      if (changed) state = next
    },
    async getCredentials(connectorId: string): Promise<Credentials | undefined> {
      return clone(connections.find((c) => c.id === defaultConnectionId(connectorId))?.credentials)
    },
    async setCredentials(connectorId: string, credentials: Credentials): Promise<void> {
      refuse()
      const id = defaultConnectionId(connectorId)
      const connection = ConnectionSchema.parse({ id, connector: connectorId, credentials })
      const idx = connections.findIndex((c) => c.id === id)
      if (idx >= 0) connections[idx] = connection
      else connections.push(connection)
    },
    async configuredConnectorIds(): Promise<Set<string>> {
      return new Set(connections.map((c) => c.connector))
    },
  }
}

export type MemoryStore = ReturnType<typeof createMemoryStore>
