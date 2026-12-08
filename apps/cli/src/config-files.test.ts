import { describe, expect, it } from "vitest"
import { configPath, emptyConfig, normalizeUrl, parseConfig, resolveConnection, savedProjectDir, withLogin, withoutLogin } from "./config-files"

describe("CLI config", () => {
  it("lives in XDG_CONFIG_HOME, else ~/.config", () => {
    expect(configPath({ XDG_CONFIG_HOME: "/x" })).toBe("/x/bodash/config.json")
    expect(configPath({})).toMatch(/\.config[/\\]bodash[/\\]config\.json$/)
  })

  it("keys instances by origin, loopback names being one", () => {
    expect(normalizeUrl("http://127.0.0.1:3000/")).toBe("http://localhost:3000")
    expect(normalizeUrl("https://dash.example.com/views")).toBe("https://dash.example.com")
    expect(normalizeUrl("dash.example.com:8080")).toBe("http://dash.example.com:8080")
    expect(() => normalizeUrl("file:///etc/passwd")).toThrow(/http/)
  })

  it("saves a login, makes it the default, and forgets it", () => {
    const now = new Date("2026-01-01T00:00:00Z")
    let cfg = withLogin(emptyConfig(), "http://127.0.0.1:3000", "bdsh_a", { now })
    expect(cfg).toEqual({ default: "http://localhost:3000", instances: { "http://localhost:3000": { token: "bdsh_a", savedAt: now.toISOString() } } })
    cfg = withLogin(cfg, "https://dash.example.com", "bdsh_b", { makeDefault: false, now })
    expect(cfg.default).toBe("http://localhost:3000")
    cfg = withoutLogin(cfg, "http://localhost:3000")
    expect(cfg.default).toBe("https://dash.example.com")
    expect(Object.keys(cfg.instances)).toEqual(["https://dash.example.com"])
    expect(parseConfig(JSON.stringify(cfg))).toEqual(cfg)
    expect(withLogin(emptyConfig(), "http://localhost:3000", undefined, { now }).instances["http://localhost:3000"]).toEqual({ savedAt: now.toISOString() })
  })

  it("resolves what was given first, the saved token only for its own instance", () => {
    const cfg = withLogin(withLogin(emptyConfig(), "https://dash.example.com", "bdsh_remote"), "http://localhost:3000", "bdsh_local")
    expect(resolveConnection({}, cfg)).toEqual({ url: "http://localhost:3000", token: "bdsh_local" })
    expect(resolveConnection({ url: "", token: "" }, cfg)).toEqual({ url: "http://localhost:3000", token: "bdsh_local" })
    expect(resolveConnection({ url: "https://dash.example.com/" }, cfg)).toEqual({ url: "https://dash.example.com/", token: "bdsh_remote" })
    expect(resolveConnection({ url: "https://other.example.com" }, cfg)).toEqual({ url: "https://other.example.com" })
    expect(resolveConnection({ url: "http://127.0.0.1:3000", token: "bdsh_env" }, cfg)).toEqual({ url: "http://127.0.0.1:3000", token: "bdsh_env" })
    expect(resolveConnection({}, undefined)).toEqual({})
  })

  it("remembers the project dir of an instance across logins", () => {
    let cfg = withLogin(emptyConfig(), "http://127.0.0.1:3000", "bdsh_a", { dir: "/home/me/bodash" })
    expect(savedProjectDir(cfg)).toBe("/home/me/bodash")
    expect(parseConfig(JSON.stringify(cfg))).toEqual(cfg)
    // `bodash login` again (a new token) keeps it.
    cfg = withLogin(cfg, "http://localhost:3000", "bdsh_b")
    expect(savedProjectDir(cfg, "http://localhost:3000")).toBe("/home/me/bodash")
    expect(savedProjectDir(cfg, "https://other.example.com")).toBeUndefined()
    expect(savedProjectDir(undefined)).toBeUndefined()
  })
})
