import { PGlite } from "@electric-sql/pglite"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createUserStore, pgliteDb, type Db } from "@bodash/store-postgres"
import type { GitHubSettings } from "./github"
import { signInWithGitHub, type Deps } from "./github-signin"
import { syncWith } from "./github-sync"
import { fakeGitHub } from "./testing/fake-github"

const opened: Db[] = []
afterEach(async () => {
  await Promise.all(opened.splice(0).map((d) => d.close()))
})

let gh: ReturnType<typeof fakeGitHub>
beforeEach(() => {
  gh = fakeGitHub()
  gh.world.orgs.acme = { installationId: 7, members: new Set(["boss", "jan", "eve"]), teams: { dev: new Set(["jan"]) } }
  for (const [i, login] of ["boss", "jan", "eve"].entries()) gh.world.accounts[login] = { id: i + 1, email: `${login}@x.io` }
  ;(globalThis as { __bodashGitHub?: unknown }).__bodashGitHub = { fetch: gh.fetch, tokens: new Map() }
})

/** jan (editor through the team) and eve (viewer) joined by themselves. */
async function joined() {
  const db = pgliteDb(await PGlite.create())
  opened.push(db)
  const settings: GitHubSettings = {
    host: "https://github.com",
    provider: "github",
    appId: "1",
    clientId: "Iv1",
    clientSecret: "s",
    privateKey: gh.privateKey,
    fromEnv: false,
    disabled: false,
    pkce: true,
    mode: "members",
    defaultRole: "viewer",
    teams: [{ org: "acme", team: "dev", role: "editor" }],
    orgs: [{ login: "acme", installationId: 7 }],
  }
  const deps: Deps = { users: createUserStore(db), settings, rules: {} }
  for (const login of ["jan", "eve"]) await signInWithGitHub(deps, { id: gh.world.accounts[login]!.id, login, name: null, email: `${login}@x.io` })
  const of = async (login: string) => (await deps.users.byEmail(`${login}@x.io`))!
  return { db, deps, of }
}

describe("the membership check", () => {
  it("follows teams and renamed logins", async () => {
    const { deps, of } = await joined()
    gh.world.orgs.acme!.teams.dev = new Set(["eve"])
    expect(await syncWith(deps)).toMatchObject({ checked: 2, roles: 2, disabled: 0, errors: [] })
    expect((await of("jan")).role).toBe("viewer")
    expect((await of("eve")).role).toBe("editor")
    gh.world.accounts.jan2 = gh.world.accounts.jan!
    gh.world.orgs.acme!.members = new Set(["boss", "jan2", "eve"])
    expect(await syncWith(deps)).toMatchObject({ disabled: 0 })
    expect((await deps.users.identities.list((await of("jan")).id))[0]!.login).toBe("jan2")
  })

  it("disables someone who left", async () => {
    const { deps, of } = await joined()
    gh.world.orgs.acme!.members.delete("jan")
    expect(await syncWith(deps)).toMatchObject({ disabled: 1, errors: [] })
    expect((await of("jan")).disabled).toBe(true)
    expect((await of("eve")).disabled).toBe(false)
  })

  it("takes nothing away when GitHub does not answer, or lists nobody", async () => {
    const { deps, of } = await joined()
    gh.world.orgs.acme!.members.delete("jan")
    gh.world.down = 503
    ;(globalThis as { __bodashGitHub?: unknown }).__bodashGitHub = { fetch: gh.fetch, tokens: new Map() }
    expect((await syncWith(deps)).errors).toHaveLength(1)
    gh.world.down = 0
    gh.world.orgs.acme!.members.clear()
    expect((await syncWith(deps)).errors).toHaveLength(1)
    expect((await of("jan")).disabled).toBe(false)
    expect((await of("jan")).role).toBe("editor")
  })

  it("asks about the person before acting on a short list", async () => {
    const { deps, of } = await joined()
    // Only public members are listed, and asking about one is refused: the permission was taken away.
    const real = gh.fetch
    ;(globalThis as { __bodashGitHub?: unknown }).__bodashGitHub = {
      tokens: new Map(),
      fetch: (async (input: string | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.includes("/memberships/")) return new Response("{}", { status: 403 })
        if (url.includes("/orgs/acme/members")) return new Response(JSON.stringify([{ id: 1, login: "boss" }]), { status: 200 })
        return real(url, init)
      }) as typeof fetch,
    }
    const r = await syncWith({ ...deps, settings: { ...deps.settings, teams: [] } })
    expect(r.disabled).toBe(0)
    expect(r.errors.length).toBeGreaterThan(0)
    expect((await of("eve")).disabled).toBe(false)
  })
})
