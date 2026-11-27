/**
 * Minimal plugin registry. Core never imports concrete plugins: the app
 * (apps/portal/plugins.ts) registers connectors and blocks at startup.
 */
export class Registry<T extends { manifest: { id: string } }> {
  private items = new Map<string, T>()

  constructor(private readonly kind: string) {}

  register(...items: T[]): this {
    for (const item of items) {
      if (this.items.has(item.manifest.id)) {
        throw new Error(`${this.kind} "${item.manifest.id}" is already registered`)
      }
      this.items.set(item.manifest.id, item)
    }
    return this
  }

  get(id: string): T | undefined {
    return this.items.get(id)
  }

  require(id: string): T {
    const item = this.items.get(id)
    if (!item) throw new Error(`Unknown ${this.kind} "${id}"`)
    return item
  }

  list(): T[] {
    return [...this.items.values()]
  }
}
