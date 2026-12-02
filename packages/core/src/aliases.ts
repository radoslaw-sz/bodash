import type { PortalStore } from "./store"

/**
 * A connector was renamed (`manifest.renamedFrom`): moves what is stored
 * under the old id — connections (`<old>:<name>` → `<new>:<name>`, credentials
 * kept) and each repository's pick of one — to the new id. Views follow on
 * read (`migrateViewInput`). Idempotent and store-agnostic (it only uses the
 * store's public API); a read-only connection store (`BODASH_CONNECTIONS`) is
 * left alone — its ids are the administrator's to change.
 */
export async function applyConnectorAliases(store: PortalStore, aliases: Readonly<Record<string, string>>): Promise<{ connections: number; picks: number }> {
  const moved = { connections: 0, picks: 0 }
  const entries = Object.entries(aliases)
  if (!entries.length) return moved
  const rename = (id: string) => {
    const head = id.slice(0, id.indexOf(":"))
    return head in aliases ? `${aliases[head]}:${id.slice(head.length + 1)}` : id
  }
  if (!store.connections.readOnly) {
    for (const [from, to] of entries) {
      for (const c of await store.connections.list(from)) {
        const id = rename(c.id)
        if (!(await store.connections.get(id))) await store.connections.save({ ...c, id, connector: to })
        await store.connections.delete(c.id)
        moved.connections++
      }
    }
  }
  const { repoConnections } = await store.state.get()
  for (const [repoId, picks] of Object.entries(repoConnections)) {
    for (const [connector, connectionId] of Object.entries(picks)) {
      if (!(connector in aliases) && rename(connectionId) === connectionId) continue
      const to = aliases[connector] ?? connector
      await store.state.setRepoConnection(repoId, connector, undefined)
      await store.state.setRepoConnection(repoId, to, rename(connectionId))
      moved.picks++
    }
  }
  return moved
}
