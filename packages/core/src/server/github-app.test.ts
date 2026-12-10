import { createVerify, generateKeyPairSync } from "node:crypto"
import { describe, expect, it } from "vitest"
import { appJwt, authorizeUrl, GITHUB_COM, githubApi, githubAppManifest, githubProviderId, normalizeGitHubHost, pkceChallenge, readBlob, signBlob } from "./github-app"

const SECRET = "s".repeat(32)

describe("the GitHub host", () => {
  it("is an https origin; another host is another provider", () => {
    expect(normalizeGitHubHost("")).toBe(GITHUB_COM)
    expect(normalizeGitHubHost("www.github.com/acme")).toBe(GITHUB_COM)
    expect(normalizeGitHubHost("https://ghe.acme.io/some/path")).toBe("https://ghe.acme.io")
    expect(() => normalizeGitHubHost("http://ghe.acme.io")).toThrow(/https/)
    expect(() => normalizeGitHubHost("https://u:p@ghe.acme.io")).toThrow(/credentials/)
    expect(normalizeGitHubHost("http://127.0.0.1:4000")).toBe("http://127.0.0.1:4000")
    expect(githubProviderId(GITHUB_COM)).toBe("github")
    expect(githubProviderId("https://ghe.acme.io")).toBe("github:ghe.acme.io")
  })
})

describe("the manifest and the sign-in URL", () => {
  it("ask for members and email addresses only, with no webhook", () => {
    const m = githubAppManifest({ bodashUrl: "https://dash.acme.io/", org: "an-organisation-with-a-very-long-name" })
    expect(m.default_permissions).toEqual({ members: "read", email_addresses: "read" })
    expect(m).not.toHaveProperty("hook_attributes")
    expect(m.callback_urls).toEqual(["https://dash.acme.io/auth/github/callback"])
    expect(m.name.length).toBeLessThanOrEqual(34)
    expect(m.public).toBe(false)
  })

  it("carry the state and, when asked, a PKCE challenge", () => {
    const u = new URL(authorizeUrl({ host: GITHUB_COM, clientId: "Iv1", redirectUri: "https://d/auth/github/callback", state: "st", verifier: "v".repeat(43) }))
    expect(u.searchParams.get("state")).toBe("st")
    expect(u.searchParams.get("code_challenge")).toBe(pkceChallenge("v".repeat(43)))
    expect(u.searchParams.get("code_challenge_method")).toBe("S256")
    expect(new URL(authorizeUrl({ host: GITHUB_COM, clientId: "Iv1", redirectUri: "x", state: "st" })).searchParams.has("code_challenge")).toBe(false)
  })
})

describe("signed values", () => {
  it("are read back only with the same secret and purpose, until they expire", () => {
    const v = signBlob(SECRET, "oauth", { next: "/x" }, 60_000)
    expect(readBlob<{ next: string }>(SECRET, "oauth", v)?.next).toBe("/x")
    expect(readBlob(SECRET, "other", v)).toBeNull()
    expect(readBlob("t".repeat(32), "oauth", v)).toBeNull()
    expect(readBlob(SECRET, "oauth", `${v}x`)).toBeNull()
    expect(readBlob(SECRET, "oauth", signBlob(SECRET, "oauth", {}, -1))).toBeNull()
    expect(readBlob(SECRET, "oauth", undefined)).toBeNull()
  })
})

describe("the app's token", () => {
  it("is an RS256 JWT of the app", () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
    const jwt = appJwt("123", privateKey.export({ type: "pkcs1", format: "pem" }).toString())
    const [head, body, sig] = jwt.split(".") as [string, string, string]
    expect(JSON.parse(Buffer.from(body, "base64url").toString()).iss).toBe("123")
    expect(createVerify("RSA-SHA256").update(`${head}.${body}`).verify(publicKey, Buffer.from(sig, "base64url"))).toBe(true)
  })
})

describe("the API", () => {
  const fake = (answers: Record<string, [number, unknown]>) => {
    const seen: string[] = []
    const fn = (async (input: string | URL) => {
      const url = String(input)
      seen.push(url)
      const [status, body] = answers[url] ?? [500, {}]
      return new Response(JSON.stringify(body), { status })
    }) as typeof fetch
    return { fn, seen }
  }
  const person = { id: 7, login: "jan" }
  const url = "https://api.github.com/orgs/acme/memberships/jan"

  it("tells 'not a member' (404) apart from 'could not ask'", async () => {
    expect(await githubApi(GITHUB_COM, fake({ [url]: [200, { state: "active", user: { id: 7 } }] }).fn).isOrgMember("t", "acme", person)).toBe(true)
    expect(await githubApi(GITHUB_COM, fake({ [url]: [404, {}] }).fn).isOrgMember("t", "acme", person)).toBe(false)
    expect(await githubApi(GITHUB_COM, fake({ [url]: [200, { state: "pending", user: { id: 7 } }] }).fn).isOrgMember("t", "acme", person)).toBe(false)
    // The login now belongs to someone else.
    expect(await githubApi(GITHUB_COM, fake({ [url]: [200, { state: "active", user: { id: 8 } }] }).fn).isOrgMember("t", "acme", person)).toBe(false)
    for (const status of [403, 429, 500]) await expect(githubApi(GITHUB_COM, fake({ [url]: [status, {}] }).fn).isOrgMember("t", "acme", person)).rejects.toMatchObject({ status })
    const down = (async () => {
      throw new Error("ECONNREFUSED")
    }) as typeof fetch
    await expect(githubApi(GITHUB_COM, down).isOrgMember("t", "acme", person)).rejects.toMatchObject({ status: 0 })
  })

  it("pages through members, and uses /api/v3 on an Enterprise Server", async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ id: i, login: `u${i}` }))
    const f = fake({
      "https://ghe.acme.io/api/v3/orgs/acme/members?per_page=100&page=1": [200, full],
      "https://ghe.acme.io/api/v3/orgs/acme/members?per_page=100&page=2": [200, [person]],
    })
    expect(await githubApi("https://ghe.acme.io", f.fn).orgMembers("t", "acme")).toHaveLength(101)
    expect(f.seen).toHaveLength(2)
  })

  it("reports a refused code exchange", async () => {
    const f = fake({ "https://github.com/login/oauth/access_token": [200, { error: "bad_verification_code" }] })
    await expect(githubApi(GITHUB_COM, f.fn).exchangeCode({ clientId: "a", clientSecret: "b", code: "c", redirectUri: "d" })).rejects.toThrow(/bad_verification_code/)
  })
})
