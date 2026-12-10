import { PGlite } from "@electric-sql/pglite"
import { afterEach, describe, expect, it, vi } from "vitest"
import { createMemoryStore, signSession, type Role } from "@bodash/core/server"
import { createTokenStore, createUserStore, pgliteDb, type Db } from "@bodash/store-postgres"

const SECRET = "s".repeat(32)
const request = vi.hoisted(() => ({ cookie: undefined as string | undefined }))
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => (request.cookie ? { value: request.cookie } : undefined) }),
}))

const opened: Db[] = []
afterEach(async () => {
  await Promise.all(opened.splice(0).map((d) => d.close()))
  vi.unstubAllEnvs()
  vi.resetModules()
  request.cookie = undefined
  delete (globalThis as { __bodashAuth?: unknown }).__bodashAuth
})

async function signedInAs(role: Role) {
  const db = pgliteDb(await PGlite.create())
  opened.push(db)
  const users = createUserStore(db)
  const m = (await users.create({ email: `${role}@x.io`, name: role, role })).member
  ;(globalThis as { __bodashAuth?: unknown }).__bodashAuth = {
    config: { enabled: true, password: "p", secret: SECRET },
    breakGlass: "form",
    users,
    tokens: createTokenStore(db),
    members: new Map(),
    usedTickets: new Map(),
  }
  request.cookie = signSession(SECRET, { u: m.id, v: String(m.sessionVersion) })
}

const offered = async () => {
  const { canAdmin, canEdit } = await import("./permissions")
  return { edit: await canEdit(), admin: await canAdmin() }
}

describe("what pages offer", () => {
  it("everything without sign-in (development, the file store): nobody may lose their buttons there", async () => {
    vi.stubEnv("BODASH_AUTH", "disabled")
    expect(await offered()).toEqual({ edit: true, admin: true })
  })

  it("nothing on the public demo", async () => {
    vi.stubEnv("BODASH_DEMO", "1")
    expect(await offered()).toEqual({ edit: false, admin: false })
  })

  it.each([
    ["viewer", false, false],
    ["editor", true, false],
    ["admin", true, true],
    ["owner", true, true],
  ] as const)("what a %s gets", async (role, edit, admin) => {
    await signedInAs(role)
    expect(await offered()).toEqual({ edit, admin })
  })
})

describe("the public demo's store", () => {
  it("lets pages read who made a view", async () => {
    const { guardSeeded } = await import("./demo")
    const store = guardSeeded(createMemoryStore())
    await expect(store.views.authors()).resolves.toEqual({})
  })
})
