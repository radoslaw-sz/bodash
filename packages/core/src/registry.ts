/**
 * Plugin registry. Core never imports concrete plugins: the app
 * (apps/portal/lib/plugins.ts) registers connectors and blocks at startup.
 *
 * Ids have two forms, so a release of BoDash can never take over (or be
 * taken over by) something a customer built:
 * - built-in: no dot (`github`, `stat-row`) — `register`;
 * - a customer's own: `<namespace>.<name>` (`acme.jira`) — `registerExternal`.
 * A manifest may list `renamedFrom` ids: the old ids still resolve (`get`),
 * and `aliases()` is what stored data is migrated with.
 */
/** One part of an id: a namespace, a name after it (`acme.jira`), a declared entity kind's name (`acme.email`). */
export const ID_SEGMENT = /^[a-z0-9][a-z0-9-]*$/

export class Registry<T extends { manifest: { id: string; renamedFrom?: readonly string[] } }> {
  private items = new Map<string, T>()
  private renamed = new Map<string, string>()

  constructor(private readonly kind: string) {}

  /** Built-in plugins: ids without a namespace. */
  register(...items: T[]): this {
    for (const item of items) {
      const id = item.manifest.id
      if (id.includes(".")) throw new Error(`${this.kind} "${id}": built-in ids have no namespace (a dot is for \`registerExternal\`)`)
      this.add(item)
    }
    return this
  }

  /** A customer's own plugins: every id must be `<namespace>.<name>`. */
  registerExternal(namespace: string, ...items: T[]): this {
    if (!ID_SEGMENT.test(namespace)) throw new Error(`Invalid namespace "${namespace}" (lowercase letters, digits and dashes)`)
    for (const item of items) {
      const id = item.manifest.id
      const name = id.slice(namespace.length + 1)
      if (!id.startsWith(`${namespace}.`) || !ID_SEGMENT.test(name)) throw new Error(`${this.kind} "${id}" must be named "${namespace}.<name>" (the namespace of this extension)`)
      this.add(item)
    }
    return this
  }

  private add(item: T) {
    const id = item.manifest.id
    if (this.items.has(id) || this.renamed.has(id)) throw new Error(`${this.kind} "${id}" is already registered`)
    for (const old of item.manifest.renamedFrom ?? []) {
      if (this.items.has(old) || this.renamed.has(old)) throw new Error(`${this.kind} "${id}": the old id "${old}" is already taken`)
      this.renamed.set(old, id)
    }
    this.items.set(id, item)
  }

  /** By current id, or by an id it was renamed from. */
  get(id: string): T | undefined {
    return this.items.get(id) ?? this.items.get(this.renamed.get(id) ?? "")
  }

  require(id: string): T {
    const item = this.get(id)
    if (!item) throw new Error(`Unknown ${this.kind} "${id}"`)
    return item
  }

  /** The id an old id was renamed to (or the id itself). */
  canonical(id: string): string {
    return this.renamed.get(id) ?? id
  }

  /** `{ oldId: currentId }` for every rename. */
  aliases(): Record<string, string> {
    return Object.fromEntries(this.renamed)
  }

  list(): T[] {
    return [...this.items.values()]
  }
}
