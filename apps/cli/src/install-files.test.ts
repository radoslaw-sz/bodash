import { describe, expect, it } from "vitest"
import { customImageOrg, initFollowUps, DEFAULT_IMAGE_ORG, generateSecrets, imageTag, mcpAddCommand, parseEnv, renderCompose, renderEnv, renderInstanceGitignore, setEnvVar } from "./install-files"

describe("init files", () => {
  it("generates distinct, long secrets", () => {
    const a = generateSecrets()
    const b = generateSecrets()
    expect(a.encryptionKey).not.toBe(b.encryptionKey)
    expect(Buffer.from(a.encryptionKey, "base64")).toHaveLength(32)
    expect(a.authSecret.length).toBeGreaterThanOrEqual(32)
    expect(a.adminPassword.length).toBeGreaterThanOrEqual(16)
  })

  it("render an env file that parses back", () => {
    const s = generateSecrets()
    const env = parseEnv(renderEnv({ url: "https://bodash.example.com", version: "1.2.3", telemetry: true }, s))
    expect(env).toMatchObject({ BODASH_VERSION: "1.2.3", BODASH_URL: "https://bodash.example.com", PG_PASSWORD: s.pgPassword, BODASH_ENCRYPTION_KEY: s.encryptionKey, BODASH_TELEMETRY: "1" })
    expect(parseEnv(renderEnv({ url: "x", version: "1", telemetry: false }, s)).BODASH_TELEMETRY).toBe("0")
  })

  it("keep the instance's secrets and backups out of git", () => {
    const lines = renderInstanceGitignore().split("\n")
    expect(lines).toContain(".env")
    expect(lines).toContain("backups/")
  })

  it("publish the port on loopback only", () => {
    expect(renderCompose(3100)).toContain('"127.0.0.1:3100:3000"')
    expect(renderCompose(3000)).not.toContain("0.0.0.0")
  })
})

describe("upgrade edits", () => {
  it("setEnvVar changes one variable and keeps the rest", () => {
    const before = "# keep me\nBODASH_VERSION=1.0.0\nPG_PASSWORD=x=y/z\n"
    expect(setEnvVar(before, "BODASH_VERSION", "1.1.0")).toBe("# keep me\nBODASH_VERSION=1.1.0\nPG_PASSWORD=x=y/z\n")
    expect(setEnvVar("A=1", "B", "2")).toBe("A=1\nB=2\n")
  })
  it("tells your own image from the official one", () => {
    expect(customImageOrg({})).toBeUndefined()
    expect(customImageOrg({ BODASH_IMAGE_ORG: "" })).toBeUndefined()
    expect(customImageOrg({ BODASH_IMAGE_ORG: DEFAULT_IMAGE_ORG })).toBeUndefined()
    expect(customImageOrg({ BODASH_IMAGE_ORG: " acme " })).toBe("acme")
  })
  it("maps a checkout version to latest", () => {
    expect(imageTag("dev")).toBe("latest")
    expect(imageTag("1.4.2")).toBe("1.4.2")
  })
})

describe("mcp command", () => {
  it("pins the client to the instance's version", () => {
    expect(mcpAddCommand({ url: "http://localhost:3000", token: "bdsh_x", cliVersion: "1.4.2" })).toBe(
      "claude mcp add -s user bodash -e BODASH_URL=http://localhost:3000 -e BODASH_TOKEN=bdsh_x -- npx -y @bodash-app/cli@1.4.2 mcp",
    )
    expect(mcpAddCommand({ url: "u", token: "t", cliVersion: "dev" })).toContain("npx -y @bodash-app/cli mcp")
  })
})

describe("after init", () => {
  const base = { interactive: true, yes: false, noMcp: false, noScan: false, hasClaude: true, mcpExists: false, repo: "/work/app" }
  it("asks on a terminal, does it with --yes, only prints without either", () => {
    expect(initFollowUps(base)).toEqual({ mcp: "ask", scan: "ask" })
    expect(initFollowUps({ ...base, yes: true })).toEqual({ mcp: "add", scan: "run" })
    expect(initFollowUps({ ...base, interactive: false })).toEqual({ mcp: "print", scan: "skip" })
  })
  it("leaves an existing bodash server alone and scans only a repository", () => {
    expect(initFollowUps({ ...base, mcpExists: true, yes: true })).toEqual({ mcp: "exists", scan: "run" })
    expect(initFollowUps({ ...base, repo: undefined }).scan).toBe("skip")
  })
  it("does nothing with Claude Code when it is missing or told not to", () => {
    expect(initFollowUps({ ...base, hasClaude: false, yes: true })).toEqual({ mcp: "print", scan: "skip" })
    expect(initFollowUps({ ...base, noMcp: true, noScan: true, yes: true })).toEqual({ mcp: "print", scan: "skip" })
  })
})
