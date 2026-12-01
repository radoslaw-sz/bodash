import { PGlite } from "@electric-sql/pglite"
import { createMemoryStore } from "@bodash/core/server"
import { describeStoreContract } from "@bodash/core/testing"
import { afterAll, describe, expect, it } from "vitest"
import { pgliteDb, type Db } from "./db"
import { MIGRATIONS, migrate } from "./migrations"
import { createPostgresStore } from "./store"

/** Postgres in-process (PGlite): one fresh database per test. */
const opened: Db[] = []
const freshDb = async () => {
  const db = pgliteDb(await PGlite.create())
  opened.push(db)
  return db
}
afterAll(async () => {
  await Promise.all(opened.map((db) => db.close()))
})

describeStoreContract("postgres (PGlite)", async (opts) => createPostgresStore(await freshDb(), { connections: createMemoryStore().connections, ...opts }))

describe("migrations", () => {
  it("apply once, also when several instances start together", async () => {
    const db = await freshDb()
    await Promise.all([migrate(db), migrate(db), migrate(db)])
    await migrate(db)
    const { rows } = await db.query<{ version: number }>("select version from schema_migrations order by version")
    expect(rows.map((r) => Number(r.version))).toEqual(MIGRATIONS.map((m) => m.version))
  })

  it("let two stores on one database share the data", async () => {
    const db = await freshDb()
    const a = createPostgresStore(db, { connections: createMemoryStore().connections })
    const b = createPostgresStore(db, { connections: createMemoryStore().connections })
    await Promise.all([a.views.save({ id: "x", title: "X", widgets: [] }), b.dashboard.update((d) => ({ items: [...(d?.items ?? []), { viewId: "x", cardId: "summary", x: 0, y: 0, w: 4, h: 4 }] }))])
    await a.dashboard.update((d) => ({ items: [...(d?.items ?? []), { viewId: "y", cardId: "summary", x: 4, y: 0, w: 4, h: 4 }] }))
    expect((await b.views.get("x"))?.title).toBe("X")
    expect((await b.dashboard.get())?.items.map((i) => i.viewId)).toEqual(["x", "y"])
  })
})
