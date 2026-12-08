import { describe, expect, it } from "vitest"
import { claudeConfigLabel, defaultLocation, mcpEntryFits, shadowingEntries, generateSecrets, imageTag, mcpAddCommand, newFollowUps, parseEnv, renderEnv, setEnvVar, telemetryChoice } from "./install-files"

describe("instance files", () => {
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
    expect(parseEnv(renderEnv({ url: "x", version: "1", telemetry: false, namespace: "calm-otter" }, s)).BODASH_NAMESPACE).toBe("calm-otter")
    expect(renderEnv({ url: "x", version: "1", telemetry: false }, s)).not.toContain("BODASH_NAMESPACE")
  })
})

describe("telemetry choice", () => {
  const tty = { interactive: true }
  it("asks on a terminal (default yes), is off where nobody sees the question", () => {
    expect(telemetryChoice(tty)).toBe("ask")
    expect(telemetryChoice({ interactive: false })).toBe(false)
    expect(telemetryChoice({ ...tty, yes: true })).toBe(false)
  })
  it("flags win; DO_NOT_TRACK turns it off", () => {
    expect(telemetryChoice({ interactive: false, telemetry: true })).toBe(true)
    expect(telemetryChoice({ ...tty, noTelemetry: true })).toBe(false)
    expect(telemetryChoice({ ...tty, doNotTrack: "1" })).toBe(false)
    expect(telemetryChoice({ ...tty, doNotTrack: "0" })).toBe("ask")
    expect(telemetryChoice({ ...tty, doNotTrack: "1", telemetry: true })).toBe(true)
  })
})

describe("project location", () => {
  it("here only when the directory is empty and outside any git repository", () => {
    expect(defaultLocation({ empty: true })).toEqual({ where: "here" })
    expect(defaultLocation({ empty: false }).where).toBe("home")
    expect(defaultLocation({ empty: true, repo: "/work/app" })).toEqual({ where: "home", why: expect.stringContaining("/work/app") })
  })
})

describe("upgrade edits", () => {
  it("setEnvVar changes one variable and keeps the rest", () => {
    const before = "# keep me\nBODASH_VERSION=1.0.0\nPG_PASSWORD=x=y/z\n"
    expect(setEnvVar(before, "BODASH_VERSION", "1.1.0")).toBe("# keep me\nBODASH_VERSION=1.1.0\nPG_PASSWORD=x=y/z\n")
    expect(setEnvVar("A=1", "B", "2")).toBe("A=1\nB=2\n")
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

describe("after new", () => {
  const base = { interactive: true, yes: false, noMcp: false, noScan: false, hasClaude: true, mcpExists: false, repo: "/work/app" }
  it("asks on a terminal, does it with --yes, only prints without either", () => {
    expect(newFollowUps(base)).toEqual({ mcp: "ask", scan: "ask" })
    expect(newFollowUps({ ...base, yes: true })).toEqual({ mcp: "add", scan: "run" })
    expect(newFollowUps({ ...base, interactive: false })).toEqual({ mcp: "print", scan: "skip" })
  })
  it("leaves an existing bodash server alone and scans only a repository", () => {
    expect(newFollowUps({ ...base, mcpExists: true, yes: true })).toEqual({ mcp: "exists", scan: "run" })
    expect(newFollowUps({ ...base, repo: undefined }).scan).toBe("skip")
  })
  it("does nothing with Claude Code when it is missing or told not to", () => {
    expect(newFollowUps({ ...base, hasClaude: false, yes: true })).toEqual({ mcp: "print", scan: "skip" })
    expect(newFollowUps({ ...base, noMcp: true, noScan: true, yes: true })).toEqual({ mcp: "print", scan: "skip" })
  })
})

describe("an existing bodash MCP server", () => {
  const out = (url: string, pkg: string) => `bodash:\n  Scope: User config\n  Type: stdio\n  Command: npx\n  Args: -y ${pkg} mcp\n  Environment:\n    BODASH_URL=${url}\n`
  const want = { url: "http://127.0.0.1:3000", pkg: "@bodash-app/cli@0.3.0" }
  it("fits only with this URL and this CLI version", () => {
    expect(mcpEntryFits(out(want.url, want.pkg), want)).toBe(true)
    expect(mcpEntryFits(out(want.url, "@bodash-app/cli@0.2.1"), want)).toBe(false)
    expect(mcpEntryFits(out("http://127.0.0.1:3001", want.pkg), want)).toBe(false)
    expect(mcpEntryFits('No MCP server named "bodash".', want)).toBeNull()
  })
  it("is replaced on --yes, asked about on a terminal, only printed otherwise", () => {
    const base = { interactive: true, yes: false, noMcp: false, noScan: true, hasClaude: true, mcpExists: false, mcpStale: true }
    expect(newFollowUps(base).mcp).toBe("ask-replace")
    expect(newFollowUps({ ...base, yes: true }).mcp).toBe("replace")
    expect(newFollowUps({ ...base, interactive: false }).mcp).toBe("print")
  })
  it("says which Claude Code configuration it writes to", () => {
    expect(claudeConfigLabel({})).toBe("~/.claude.json")
    expect(claudeConfigLabel({ CLAUDE_CONFIG_DIR: "/home/me/.claude-work" })).toContain("/home/me/.claude-work/.claude.json")
  })
})

describe("local bodash servers in other repositories", () => {
  const want = { url: "http://127.0.0.1:3000", pkg: "@bodash-app/cli@0.3.1" }
  const entry = (args: string[], env: Record<string, string>) => ({ mcpServers: { bodash: { type: "stdio", command: "npx", args, env } } })
  it("lists the ones that are not this server, with why", () => {
    const config = {
      projects: {
        "/work/old": entry(["-y", "@bodash-app/cli@0.1.1", "mcp"], { BODASH_URL: "http://localhost:3000", BODASH_TOKEN: "bdsh_x" }),
        "/work/same": entry(["-y", "@bodash-app/cli@0.3.1", "mcp"], { BODASH_URL: "http://localhost:3000" }),
        "/work/other": entry(["-y", "@bodash-app/cli@0.3.1", "mcp"], { BODASH_URL: "https://dash.example.com" }),
        "/work/none": { mcpServers: { github: {} } },
      },
    }
    const found = shadowingEntries(config, want)
    expect(found.map((e) => e.dir)).toEqual(["/work/old", "/work/other"])
    expect(found[0]!.why).toMatch(/token written into the entry.*another CLI \(@bodash-app\/cli@0\.1\.1\)/)
    expect(found[1]!.why).toMatch(/another URL \(https:\/\/dash\.example\.com\)/)
  })
  it("copes with a config without projects", () => {
    expect(shadowingEntries({}, want)).toEqual([])
    expect(shadowingEntries(null, want)).toEqual([])
  })
})
