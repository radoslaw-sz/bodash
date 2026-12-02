import { describe, expect, it } from "vitest"
import { applyConnectorAliases } from "./aliases"
import { createMemoryStore } from "./server/memory-store"
import { migrateViewInput } from "./view"

const aliases = { jira: "acme.jira" }
const blocks = { promotions: [], known: () => true, connectorAliases: aliases }

describe("renamed connectors in views", () => {
  const widget = (connector: string, extra: object = {}) => ({ block: "list", props: {}, source: { connector, resource: "issues", ...extra } })

  it("rewrites sources, extra inputs and scopes, and is idempotent", () => {
    const view = {
      id: "v", title: "V", scope: { connection: ["jira:work", "github:work"], "jira:project": ["A"] },
      widgets: [widget("jira", { scope: { "jira:project": ["B"], connection: ["jira:work"] } }), { ...widget("github"), sources: { extra: { connector: "jira", resource: "issues" } } }],
    }
    const once = migrateViewInput(view, blocks) as typeof view & { widgets: { source: { connector: string; scope?: object }; sources?: { extra: { connector: string } } }[] }
    expect(once.scope).toEqual({ connection: ["acme.jira:work", "github:work"], "acme.jira:project": ["A"] })
    expect(once.widgets[0]!.source).toMatchObject({ connector: "acme.jira", scope: { "acme.jira:project": ["B"], connection: ["acme.jira:work"] } })
    expect(once.widgets[1]!.source.connector).toBe("github")
    expect(once.widgets[1]!.sources!.extra.connector).toBe("acme.jira")
    expect(migrateViewInput(once, blocks)).toEqual(once)
  })

  it("leaves views alone without aliases", () => {
    const view = { id: "v", title: "V", widgets: [widget("jira")] }
    expect(migrateViewInput(view, { promotions: [], known: () => true })).toEqual(view)
  })
})

describe("applyConnectorAliases", () => {
  it("moves connections and repository picks, keeps credentials, and is idempotent", async () => {
    const store = createMemoryStore()
    await store.connections.save({ id: "jira:work", connector: "jira", name: "Work", credentials: { token: "t" } })
    await store.connections.save({ id: "github:work", connector: "github", credentials: { token: "g" } })
    await store.state.setRepoConnection("github.com/acme/api", "jira", "jira:work")
    await store.state.setRepoConnection("github.com/acme/api", "github", "github:work")

    expect(await applyConnectorAliases(store, aliases)).toEqual({ connections: 1, picks: 1 })
    expect(await store.connections.get("jira:work")).toBeUndefined()
    expect(await store.connections.get("acme.jira:work")).toMatchObject({ connector: "acme.jira", name: "Work", credentials: { token: "t" } })
    expect((await store.state.get()).repoConnections["github.com/acme/api"]).toEqual({ github: "github:work", "acme.jira": "acme.jira:work" })
    expect(await applyConnectorAliases(store, aliases)).toEqual({ connections: 0, picks: 0 })
  })

  it("does not overwrite a connection that already exists under the new id", async () => {
    const store = createMemoryStore()
    await store.connections.save({ id: "jira:work", connector: "jira", credentials: { token: "old" } })
    await store.connections.save({ id: "acme.jira:work", connector: "acme.jira", credentials: { token: "new" } })
    await applyConnectorAliases(store, aliases)
    expect((await store.connections.get("acme.jira:work"))?.credentials.token).toBe("new")
    expect(await store.connections.get("jira:work")).toBeUndefined()
  })
})
