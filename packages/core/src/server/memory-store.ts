import { ConnectionSchema } from "../connection"
import { DashboardSchema, type Dashboard } from "../dashboard"
import { ScanProgressSchema, type ScanProgress } from "../progress"
import { checkSandboxLimits, type SandboxBlockStore, type SandboxBlockVersion, sandboxVersion } from "../sandbox"
import { ScanResultSchema, type ScanResult } from "../scan"
import {
  createMutex,
  emptyPortalState,
  finishedProgress,
  nextProgress,
  StoreReadOnlyError,
  withDismissed,
  withoutConnection,
  withRepoConnection,
  type PortalState,
  type PortalStore,
  type StoreOptions,
} from "../store"
import { migrateViewInput, ViewSpecSchema, type ViewSpec } from "../view"
import type { Connection } from "../connection"

/** Thrown when the public demo's store refuses a write (HTTP 403). */
export class DemoReadOnlyError extends StoreReadOnlyError {
  constructor(message = "This public demo is read-only.") {
    super(message)
    this.name = "DemoReadOnlyError"
  }
}

const clone = <T>(value: T): T => (value == null ? value : structuredClone(value))

/** Sandbox block versions in memory (same rules as the file store: numbers never reused, limits). */
export function createMemorySandboxBlockStore(refuse: () => void = () => {}): SandboxBlockStore {
  const blocks = new Map<string, { last: number; versions: Map<number, SandboxBlockVersion> }>()
  const existing = (id: string) => [...(blocks.get(id)?.versions.values() ?? [])].sort((a, b) => a.version - b.version)
  const serial = createMutex()
  return {
    save: (input, compiled, author) =>
      serial(async () => {
        refuse()
        const live = [...blocks.values()].filter((b) => b.versions.size).length
        checkSandboxLimits(input.id, existing(input.id).length, live)
        const entry = blocks.get(input.id) ?? { last: 0, versions: new Map() }
        const saved = sandboxVersion(input, compiled, author, entry.last + 1)
        entry.last = saved.version
        entry.versions.set(saved.version, saved)
        blocks.set(input.id, entry)
        return clone(saved)
      }),
    get: async (id, version) => clone(version === undefined ? existing(id).at(-1) : blocks.get(id)?.versions.get(version)),
    list: async () => clone([...blocks.keys()].sort().flatMap((id) => existing(id).slice(-1))),
    versions: async (id) => clone(existing(id)),
    async removeVersion(id, version) {
      refuse()
      return blocks.get(id)?.versions.delete(version) ?? false
    },
    async remove(id) {
      refuse()
      const entry = blocks.get(id)
      if (!entry?.versions.size) return false
      entry.versions.clear() // `last` stays: numbers are never reused
      return true
    },
  }
}

/**
 * The whole PortalStore in memory: the public demo (seeded, then `lock()`ed so
 * every write throws `DemoReadOnlyError`) and tests.
 */
export function createMemoryStore(opts: StoreOptions = {}): PortalStore & { lock(): void } {
  let locked = false
  const refuse = () => {
    if (locked) throw new DemoReadOnlyError()
  }

  let views: ViewSpec[] = []
  let dashboard: Dashboard | null = null
  const scans = new Map<string, ScanResult>()
  const progress = new Map<string, ScanProgress>()
  let state: PortalState = emptyPortalState()
  let connections: Connection[] = []
  const dashboardLock = createMutex()

  const upsertView = (input: Parameters<PortalStore["views"]["save"]>[0]) => {
    const view = ViewSpecSchema.parse(migrateViewInput({ ...input, updatedAt: new Date().toISOString() }, opts.blocks))
    const idx = views.findIndex((v) => v.id === view.id)
    if (idx >= 0) views[idx] = view
    else views.push(view)
    return clone(view)
  }
  const readView = (v: ViewSpec) => ViewSpecSchema.parse(migrateViewInput(clone(v), opts.blocks))
  const setDashboard = (input: Dashboard) => {
    dashboard = DashboardSchema.parse(input)
    return clone(dashboard)
  }
  const changeState = async (fn: (s: PortalState) => PortalState | undefined) => {
    refuse()
    state = fn(state) ?? state
  }

  return {
    lock() {
      locked = true
    },
    views: {
      authors: async () => ({}),
      // migrated on read too, like the other stores: the catalog may have changed since the save
      list: async () => views.map(readView),
      get: async (id) => {
        const v = views.find((v) => v.id === id)
        return v && readView(v)
      },
      async create(input) {
        refuse()
        if (views.some((v) => v.id === input.id)) return undefined
        return upsertView(input)
      },
      async save(input) {
        refuse()
        return upsertView(input)
      },
      async delete(id) {
        refuse()
        const next = views.filter((v) => v.id !== id)
        const removed = next.length !== views.length
        views = next
        return removed
      },
    },
    dashboard: {
      get: async () => clone(dashboard),
      async save(input) {
        refuse()
        return setDashboard(input)
      },
      update: (fn) =>
        dashboardLock(async () => {
          refuse()
          return setDashboard(await fn(clone(dashboard)))
        }),
    },
    scans: {
      list: async () => clone([...scans.values()].sort((a, b) => (b.scannedAt ?? "").localeCompare(a.scannedAt ?? ""))),
      get: async (repoId) => clone(scans.get(repoId) ?? null),
      async save(input) {
        refuse()
        const scan = ScanResultSchema.parse(input)
        scan.scannedAt ??= new Date().toISOString()
        scans.set(scan.repo.id, scan)
        return clone(scan)
      },
      async delete(repoId) {
        refuse()
        return scans.delete(repoId)
      },
    },
    progress: {
      get: async (repoId) => clone(progress.get(repoId) ?? null),
      list: async () => clone([...progress.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))),
      async append(event) {
        refuse()
        const next = ScanProgressSchema.parse(nextProgress(progress.get(event.repoId), event))
        progress.set(event.repoId, next)
        return clone(next)
      },
      async finish(repoId, repoName, message) {
        refuse()
        const done = finishedProgress(progress.get(repoId), repoName, message)
        if (done) progress.set(repoId, ScanProgressSchema.parse(done))
      },
      async delete(repoId) {
        refuse()
        progress.delete(repoId)
      },
    },
    state: {
      get: async () => clone(state),
      setRepoConnection: (repoId, connectorId, connectionId) => changeState((s) => withRepoConnection(s, repoId, connectorId, connectionId)),
      setOnboardingSkipped: (skipped) => changeState((s) => ({ ...s, onboardingSkipped: skipped })),
      setDismissed: (kind, id, dismissed) => changeState((s) => withDismissed(s, kind, id, dismissed)),
      forgetConnection: (connectionId) => changeState((s) => withoutConnection(s, connectionId)),
    },
    connections: {
      list: async (connectorId) => clone(connectorId ? connections.filter((c) => c.connector === connectorId) : connections),
      get: async (id) => clone(connections.find((c) => c.id === id)),
      async save(input) {
        refuse()
        const connection = ConnectionSchema.parse(input)
        const idx = connections.findIndex((c) => c.id === connection.id)
        if (idx >= 0) connections[idx] = connection
        else connections.push(connection)
        return clone(connection)
      },
      async delete(id) {
        refuse()
        connections = connections.filter((c) => c.id !== id)
      },
      configuredConnectorIds: async () => new Set(connections.map((c) => c.connector)),
    },
    sandboxBlocks: createMemorySandboxBlockStore(refuse),
  }
}

export type MemoryStore = ReturnType<typeof createMemoryStore>
