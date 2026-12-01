import type { PortalStore } from "@bodash/core"

/**
 * Copies a Portal's data from one store to another, e.g. `.bodash/` files
 * into Postgres (`pnpm bodash store import`). Only through the PortalStore
 * interface, so any pair works. What it does not copy, and why:
 * - connections: credentials never go into the database (BODASH_CONNECTIONS);
 * - scan progress: the live log of the last scan run, informational only.
 * Sandbox block numbers are kept, gaps included (a gap is saved and removed
 * again), so widgets that pin a version still find it.
 */

export interface ImportReport {
  views: number
  dashboardCards: number
  scans: number
  dismissed: number
  repoConnections: number
  sandboxBlocks: number
  sandboxVersions: number
  skipped: string[]
}

export async function importStore(from: PortalStore, to: PortalStore, opts: { force?: boolean } = {}): Promise<ImportReport> {
  if (!opts.force) {
    const [views, scans, dashboard, blocks] = await Promise.all([to.views.list(), to.scans.list(), to.dashboard.get(), to.sandboxBlocks.list()])
    if (views.length || scans.length || dashboard || blocks.length)
      throw new Error(`the target store is not empty (${views.length} views, ${scans.length} scans, ${blocks.length} sandbox blocks${dashboard ? ", a dashboard" : ""}) — pass force to write over it`)
  }
  const report: ImportReport = { views: 0, dashboardCards: 0, scans: 0, dismissed: 0, repoConnections: 0, sandboxBlocks: 0, sandboxVersions: 0, skipped: [] }

  // Sandbox blocks first: views are validated against them when the Portal opens them.
  for (const latest of await from.sandboxBlocks.list()) {
    const versions = await from.sandboxBlocks.versions(latest.id)
    const existing = await to.sandboxBlocks.versions(latest.id)
    if (existing.length) {
      report.skipped.push(`sandbox block "${latest.id}" (already in the target)`)
      continue
    }
    let next = 1
    for (const v of versions) {
      const input = { id: v.id, title: v.title, description: v.description, code: v.code, props: v.props, inputs: v.inputs, fieldRefs: v.fieldRefs, examples: v.examples }
      // Keep the numbering: fill gaps (removed versions) with a copy that is removed right away.
      for (; next < v.version; next++) {
        const gap = await to.sandboxBlocks.save(input, v.compiled, v.author)
        await to.sandboxBlocks.removeVersion(gap.id, gap.version)
      }
      const saved = await to.sandboxBlocks.save(input, v.compiled, v.author)
      if (saved.version !== v.version) throw new Error(`sandbox block "${v.id}": version ${v.version} became ${saved.version} — the target already had versions of it`)
      next = v.version + 1
      report.sandboxVersions++
    }
    report.sandboxBlocks++
  }

  for (const view of await from.views.list()) {
    await to.views.save(view)
    report.views++
  }
  const dashboard = await from.dashboard.get()
  if (dashboard) {
    await to.dashboard.save(dashboard)
    report.dashboardCards = dashboard.items.length
  }
  for (const scan of await from.scans.list()) {
    await to.scans.save(scan)
    report.scans++
  }

  const state = await from.state.get()
  for (const kind of ["integrations", "views"] as const)
    for (const id of state.dismissed[kind]) {
      await to.state.setDismissed(kind, id, true)
      report.dismissed++
    }
  for (const [repoId, picks] of Object.entries(state.repoConnections))
    for (const [connector, connection] of Object.entries(picks)) {
      await to.state.setRepoConnection(repoId, connector, connection)
      report.repoConnections++
    }
  if (state.onboardingSkipped) await to.state.setOnboardingSkipped(true)

  const connections = await from.connections.list()
  if (connections.length) report.skipped.push(`${connections.length} connections (credentials stay out of the database: set BODASH_CONNECTIONS)`)
  const progress = await from.progress.list()
  if (progress.length) report.skipped.push(`scan progress of ${progress.length} repositories (live log only)`)
  return report
}
