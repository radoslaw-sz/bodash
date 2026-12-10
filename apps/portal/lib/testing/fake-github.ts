import { generateKeyPairSync } from "node:crypto"

/**
 * GitHub as much as BoDash uses it, in memory: tests pass `fetch`, the browser end-to-end test serves `handle` over
 * HTTP (as an Enterprise Server: the API under /api/v3).
 */

export interface FakeAccount {
  id: number
  name?: string
  email?: string
  verified?: boolean
}

export function fakeGitHub() {
  const world = {
    accounts: {} as Record<string, FakeAccount>,
    orgs: {} as Record<string, { installationId: number; members: Set<string>; teams: Record<string, Set<string>> }>,
    /** Answers every API call with this status (an outage, a rate limit). */
    down: 0,
    requests: [] as string[],
  }
  const privateKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs1", format: "pem" }).toString()

  const person = (login: string) => ({ id: world.accounts[login]!.id, login, name: world.accounts[login]!.name ?? null })
  const orgOfInstallation = (id: number) => Object.entries(world.orgs).find(([, o]) => o.installationId === id)?.[0]

  function handle(method: string, rawPath: string, auth = "", body = ""): { status: number; body?: unknown } {
    const url = new URL(rawPath, "http://fake")
    const path = url.pathname.replace(/^\/api\/v3/, "")
    world.requests.push(`${method} ${path}`)
    const bearer = auth.replace(/^Bearer /, "")
    const ok = (b: unknown) => ({ status: 200, body: b })
    const none = { status: 404, body: { message: "Not Found" } }
    let m: RegExpMatchArray | null

    if (path === "/login/oauth/access_token") {
      const login = new URLSearchParams(body).get("code")?.replace(/^code-/, "") ?? ""
      return ok(world.accounts[login] ? { access_token: `user:${login}` } : { error: "bad_verification_code" })
    }
    if (world.down) return { status: world.down, body: { message: "unavailable" } }
    if (/^\/app-manifests\/[^/]+\/conversions$/.test(path))
      return { status: 201, body: { id: 4242, slug: "bodash-acme", name: "BoDash acme", client_id: "Iv1.fake", client_secret: "fake-secret", pem: privateKey, html_url: "http://fake/apps/bodash-acme" } }
    if (path === "/user" || path === "/user/emails") {
      const login = bearer.replace(/^user:/, "")
      const a = world.accounts[login]
      if (!a) return { status: 401 }
      return ok(path === "/user" ? person(login) : a.email ? [{ email: a.email, primary: true, verified: a.verified ?? true }] : [])
    }
    if ((m = path.match(/^\/users\/([^/]+)$/))) return world.accounts[m[1]!] ? ok(person(m[1]!)) : none
    if ((m = path.match(/^\/app\/installations\/(\d+)(\/access_tokens)?$/))) {
      const org = orgOfInstallation(Number(m[1]))
      if (!org) return none
      return m[2] ? { status: 201, body: { token: `install:${org}`, expires_at: new Date(Date.now() + 3600_000).toISOString() } } : ok({ id: Number(m[1]), account: { login: org, type: "Organization" } })
    }
    if ((m = path.match(/^\/orgs\/([^/]+)(\/.*)$/))) {
      const [, name, rest] = m as unknown as [string, string, string]
      const org = world.orgs[name]
      if (!org) return none
      if (rest === "/installation") return ok({ id: org.installationId, account: { login: name } })
      if (bearer !== `install:${name}`) return { status: 403, body: { message: "Resource not accessible by integration" } }
      let n: RegExpMatchArray | null
      if ((n = rest.match(/^\/memberships\/([^/]+)$/))) return org.members.has(n[1]!) ? ok({ state: "active", user: person(n[1]!) }) : none
      if ((n = rest.match(/^\/teams\/([^/]+)\/memberships\/([^/]+)$/))) return org.teams[n[1]!]?.has(n[2]!) ? ok({ state: "active" }) : none
      if (rest === "/members") return ok([...org.members].map(person))
      if (rest === "/teams") return ok(Object.keys(org.teams).map((slug) => ({ slug, name: slug })))
      if ((n = rest.match(/^\/teams\/([^/]+)\/members$/))) return org.teams[n[1]!] ? ok([...org.teams[n[1]!]!].map(person)) : none
    }
    return none
  }

  const fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const r = handle((init.method ?? "GET").toUpperCase(), url.pathname + url.search, new Headers(init.headers).get("authorization") ?? "", typeof init.body === "string" ? init.body : "")
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status })
  }) as typeof globalThis.fetch

  return { world, handle, fetch, privateKey }
}
