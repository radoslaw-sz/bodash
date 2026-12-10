import { PGlite } from "@electric-sql/pglite"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { breakGlassActor, createUserStore, pgliteDb, type Db, type UserStore } from "@bodash/store-postgres"
import type { GitHubSettings } from "./github"
import { linkToAccount, signInWithGitHub, type Deps, type Person } from "./github-signin"
import { fakeGitHub } from "./testing/fake-github"

const opened: Db[] = []
afterEach(async () => {
  await Promise.all(opened.splice(0).map((d) => d.close()))
})

let gh: ReturnType<typeof fakeGitHub>
beforeEach(() => {
  gh = fakeGitHub()
  gh.world.orgs.acme = { installationId: 7, members: new Set(["jan", "ada", "eve"]), teams: { platform: new Set(["ada"]), dev: new Set(["ada", "jan"]) } }
  for (const [i, login] of ["jan", "ada", "eve", "out"].entries()) gh.world.accounts[login] = { id: i + 1, name: login.toUpperCase(), email: `${login}@x.io` }
  ;(globalThis as { __bodashGitHub?: unknown }).__bodashGitHub = { fetch: gh.fetch, tokens: new Map() }
})

const settings = (patch: Partial<GitHubSettings> = {}): GitHubSettings => ({
  host: "https://github.com",
  provider: "github",
  appId: "1",
  clientId: "Iv1",
  clientSecret: "s",
  privateKey: gh.privateKey,
  fromEnv: false,
  disabled: false,
  pkce: true,
  mode: "invited",
  defaultRole: "viewer",
  teams: [],
  orgs: [{ login: "acme", installationId: 7 }],
  ...patch,
})

async function deps(patch: Partial<GitHubSettings> = {}): Promise<Deps & { users: UserStore; db: Db }> {
  const db = pgliteDb(await PGlite.create())
  opened.push(db)
  return { db, users: createUserStore(db), settings: settings(patch), rules: {} }
}
const who = (login: string): Person => ({ id: gh.world.accounts[login]!.id, login, name: gh.world.accounts[login]!.name!, email: gh.world.accounts[login]!.email })
const account = async (d: Deps, email: string, role: "viewer" | "editor" | "admin" | "owner", extra: { emailVerified?: boolean; passwordHash?: string | null } = {}) =>
  (await d.users.create({ email, name: email, role, emailVerified: true, passwordHash: "scrypt$x", ...extra })).member

describe("who a GitHub sign-in is", () => {
  it("links an editor's confirmed address, and never an admin's or an unconfirmed one", async () => {
    const d = await deps()
    const editor = await account(d, "jan@x.io", "editor")
    expect(await signInWithGitHub(d, who("jan"))).toMatchObject({ ok: true, joined: "linked", member: { id: editor.id, role: "editor" } })
    expect(await signInWithGitHub(d, who("jan"))).toMatchObject({ ok: true, member: { id: editor.id } })

    await account(d, "ada@x.io", "admin")
    expect(await signInWithGitHub(d, who("ada"))).toMatchObject({ ok: false, message: expect.stringContaining("link GitHub under Account") })
    await account(d, "eve@x.io", "viewer", { emailVerified: false })
    expect(await signInWithGitHub(d, who("eve"))).toMatchObject({ ok: false, message: expect.stringContaining("link GitHub under Account") })
    expect((await d.users.list()).length).toBe(3)
  })

  it("lets in only members of an allowed organisation", async () => {
    const d = await deps({ mode: "members" })
    expect(await signInWithGitHub(d, who("out"))).toMatchObject({ ok: false, message: expect.stringContaining("not a member of acme") })
    expect(await d.users.list()).toEqual([])
  })

  it("only knows invited people until members may join", async () => {
    const d = await deps()
    expect(await signInWithGitHub(d, who("jan"))).toMatchObject({ ok: false, message: expect.stringContaining("invitation") })
    await d.users.invites.create(breakGlassActor(), { role: "editor", email: "jan@x.io" })
    expect(await signInWithGitHub(d, who("jan"))).toMatchObject({ ok: true, joined: "new", member: { role: "editor", joinedVia: "invite", hasPassword: false } })
  })

  it("accepts an invitation link, taking the role from it", async () => {
    const d = await deps()
    const { secret } = await d.users.invites.create(breakGlassActor(), { role: "admin" })
    expect(await signInWithGitHub(d, who("jan"), secret)).toMatchObject({ ok: true, member: { role: "admin", email: "jan@x.io" } })
    expect(await signInWithGitHub(d, who("eve"), secret)).toMatchObject({ ok: false, message: expect.stringContaining("expired") })
  })

  it("gives someone who joins the highest role of their teams, else the default", async () => {
    const d = await deps({ mode: "members", defaultRole: "viewer", teams: [{ org: "acme", team: "dev", role: "editor" }, { org: "acme", team: "platform", role: "admin" }] })
    expect(await signInWithGitHub(d, who("ada"))).toMatchObject({ ok: true, member: { role: "admin", roleSource: "sso", roleSourceRef: "acme/platform", joinedVia: "github" } })
    expect(await signInWithGitHub(d, who("eve"))).toMatchObject({ ok: true, member: { role: "viewer", roleSource: "sso", roleSourceRef: "acme" } })
  })

  it("follows a team at the next sign-in, but not over a role an admin set", async () => {
    const d = await deps({ mode: "members", teams: [{ org: "acme", team: "dev", role: "editor" }] })
    const first = await signInWithGitHub(d, who("eve"))
    const id = first.ok ? first.member.id : ""
    gh.world.orgs.acme!.teams.dev!.add("eve")
    expect(await signInWithGitHub(d, who("eve"))).toMatchObject({ ok: true, member: { role: "editor" } })
    await d.users.setRole(breakGlassActor(), id, "viewer")
    expect(await signInWithGitHub(d, who("eve"))).toMatchObject({ ok: true, member: { role: "viewer", roleSource: "manual" } })
  })

  it("never reaches an account through another host's identity", async () => {
    const d = await deps()
    await account(d, "jan@x.io", "editor")
    await signInWithGitHub(d, who("jan"))
    const ghes = { ...d, settings: settings({ provider: "github:ghe.evil.io" }) }
    // Same numeric id on another host: not the linked identity, and the address is already taken by a linked account.
    expect(await signInWithGitHub(ghes, { ...who("jan"), email: "someone@x.io" })).toMatchObject({ ok: false })
  })
})

describe("someone who left the organisation", () => {
  it("is disabled when the account came from GitHub", async () => {
    const d = await deps({ mode: "members" })
    await signInWithGitHub(d, who("jan"))
    gh.world.orgs.acme!.members.delete("jan")
    expect(await signInWithGitHub(d, who("jan"))).toMatchObject({ ok: false, message: expect.stringContaining("no longer a member") })
    expect((await d.users.byEmail("jan@x.io"))!.disabled).toBe(true)
    expect(await signInWithGitHub(d, who("jan"))).toMatchObject({ ok: false, message: expect.stringContaining("disabled") })
  })

  it("only loses the link when invited with a password", async () => {
    const d = await deps()
    const m = await account(d, "jan@x.io", "editor")
    await signInWithGitHub(d, who("jan"))
    gh.world.orgs.acme!.members.delete("jan")
    await signInWithGitHub(d, who("jan"))
    expect((await d.users.get(m.id))!.disabled).toBe(false)
    expect(await d.users.identities.list(m.id)).toEqual([])
  })

  it("loses nothing while GitHub does not answer", async () => {
    const d = await deps({ mode: "members" })
    await signInWithGitHub(d, who("jan"))
    gh.world.down = 503
    gh.world.orgs.acme!.members.delete("jan")
    expect(await signInWithGitHub(d, who("jan"))).toMatchObject({ ok: true })
    expect((await d.users.byEmail("jan@x.io"))!.disabled).toBe(false)
    // But not for ever: after 30 days without a confirmation GitHub sign-in stops letting them in.
    await d.db.query("update user_identities set last_verified_at = now() - interval '31 days'")
    expect(await signInWithGitHub(d, who("jan"))).toMatchObject({ ok: false, message: expect.stringContaining("could not confirm") })
    expect(await signInWithGitHub(d, who("eve"))).toMatchObject({ ok: false, message: expect.stringContaining("could not confirm") })
  })
})

describe("linking from the account page", () => {
  it("works for any role, once per GitHub account and only for members", async () => {
    const d = await deps()
    const [owner, other] = [await account(d, "boss@x.io", "owner"), await account(d, "two@x.io", "viewer")]
    expect(await linkToAccount(d, who("out"), owner)).toMatchObject({ ok: false, message: expect.stringContaining("not a member") })
    expect(await linkToAccount(d, who("jan"), owner)).toEqual({ ok: true })
    expect(await linkToAccount(d, who("jan"), other)).toMatchObject({ ok: false, message: expect.stringContaining("another account") })
    expect(await linkToAccount(d, who("ada"), owner)).toMatchObject({ ok: false, message: expect.stringContaining("Unlink") })
    expect(await signInWithGitHub(d, who("jan"))).toMatchObject({ ok: true, member: { id: owner.id } })
  })
})
