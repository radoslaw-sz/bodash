import { SDK_VERSION } from "@bodash/core"
import { describe, expect, it } from "vitest"
import {
  checkNamespace,
  projectSkeleton,
  randomNamespace,
  renderDeployDockerfile,
  renderExtManifest,
  renderGitignore,
  renderProjectCompose,
  renderProjectPackageJson,
  sameSandboxBlock,
  sandboxBlockFiles,
  sdkCompatible,
} from "./project-files"

describe("project files", () => {
  it("bodash.ext.json asks for the SDK's major", () => {
    expect(JSON.parse(renderExtManifest("acme", "1.2.0"))).toEqual({ namespace: "acme", sdk: "^1" })
  })

  it("package.json depends on the published SDK and pins the CLI (= the BoDash version)", () => {
    const pkg = JSON.parse(renderProjectPackageJson("acme", { sdkVersion: SDK_VERSION, cliVersion: "0.3.0" }))
    expect(pkg.dependencies).toEqual({ "@bodash-app/sdk": `^${SDK_VERSION}` })
    expect(pkg.devDependencies["@bodash-app/cli"]).toBe("^0.3.0")
    expect(JSON.stringify(pkg)).not.toMatch(/@bodash\/|workspace:/)
  })

  it("has no .mcp.json: `new` registers the MCP server for every repository", () => {
    expect(Object.keys(projectSkeleton("acme", { sdkVersion: SDK_VERSION, cliVersion: "0.3.0", port: 3000 }))).not.toContain(".mcp.json")
  })

  it("keeps secrets and build output out of git", () => {
    for (const p of [".env", "backups/", ".bodash/", ".bodash-dev/"]) expect(renderGitignore().split("\n")).toContain(p)
  })

  it("compose: the instance mounts the bundle read-only; dev runs without sign-in, on loopback only", () => {
    const c = renderProjectCompose(3000)
    expect(c).toContain(`"./.bodash/ext:/app/extensions:ro"`)
    expect(c).toContain(`ports: ["127.0.0.1:3000:3000"]`)
    const dev = c.slice(c.indexOf("\n  dev:"))
    expect(dev).toContain("profiles: [dev]")
    expect(dev).toContain("BODASH_AUTH: disabled")
    // No env_file: a fresh clone has no extra file, and a missing env_file breaks every compose command.
    expect(dev).not.toContain("env_file")
    expect(dev).toContain("BODASH_CONNECTIONS: ${BODASH_DEV_CONNECTIONS:-}")
    expect(dev).toMatch(/ports: \["127\.0\.0\.1:\$\{BODASH_DEV_PORT:-3100\}:3000"\]/)
    // Every published port is on loopback.
    for (const m of c.matchAll(/ports: \["([^"]+)"\]/g)) expect(m[1]).toMatch(/^127\.0\.0\.1:/)
  })

  it("the deploy image is the official one plus the bundle", () => {
    expect(renderDeployDockerfile({ version: "0.3.0" })).toMatch(/^FROM ghcr\.io\/radoslaw-sz\/bodash:0\.3\.0\nCOPY ext\/ \/app\/extensions\/$/m)
    expect(renderDeployDockerfile({ org: "acme", version: "0.3.0" })).toContain("FROM ghcr.io/acme/bodash:0.3.0")
  })

  it("namespaces are checked", () => {
    expect(checkNamespace("acme")).toBe("acme")
    expect(() => checkNamespace("Acme")).toThrow(/not a namespace/)
  })

  it("a random namespace is two readable words that pass the check", () => {
    expect(randomNamespace(() => 0)).toBe("amber-badger")
    expect(randomNamespace(() => 0.9999)).toBe("wise-wren")
    for (let i = 0; i < 50; i++) expect(checkNamespace(randomNamespace())).toMatch(/^[a-z]+-[a-z]+$/)
  })
})

describe("sdkCompatible", () => {
  it("accepts an image whose SDK fits the range and is not older than the installed SDK", () => {
    expect(sdkCompatible({ range: "^1", installed: "1.2.0", image: "1.3.0" })).toBe(true)
  })
  it("refuses an image without the label (older than runtime extensions), another major, and one older than the installed SDK", () => {
    expect(sdkCompatible({ range: "^1", installed: "1.2.0", image: undefined })).toMatch(/predates runtime extensions/)
    expect(sdkCompatible({ range: "^1", installed: "1.2.0", image: "2.0.0" })).toMatch(/asks for SDK \^1, this image provides 2\.0\.0/)
    expect(sdkCompatible({ range: "^1", installed: "1.4.0", image: "1.3.0" })).toMatch(/@bodash-app\/sdk is 1\.4\.0, this image provides SDK 1\.3\.0/)
  })
})

describe("sandbox blocks in git", () => {
  const block = { id: "heat", title: "Heat", description: "d", code: "export default function B() { return null }", props: { type: "object", properties: {} }, inputs: {}, fieldRefs: [], examples: [{ props: {} }] }

  it("writes block.json without id and code, block.tsx with a final newline", () => {
    const f = sandboxBlockFiles(block)
    expect(JSON.parse(f.json)).toEqual({ title: "Heat", description: "d", props: block.props, inputs: {}, fieldRefs: [], examples: [{ props: {} }] })
    expect(f.code.endsWith("}\n")).toBe(true)
  })

  it("compares a file with the saved version regardless of key order, defaults and the final newline", () => {
    const fromFile = { ...JSON.parse(sandboxBlockFiles(block).json), id: "heat", code: sandboxBlockFiles(block).code }
    expect(sameSandboxBlock(fromFile, { ...block, props: undefined } as never)).toBe(true)
    expect(sameSandboxBlock(fromFile, { ...block, title: "Other" })).toBe(false)
  })
})

describe("examples/project-acme", () => {
  it("is what `bodash new acme` writes (no drift between the example and the CLI)", async () => {
    const { readFileSync } = await import("node:fs")
    const { projectSkeleton } = await import("./project-files")
    const dir = new URL("../../../examples/project-acme/", import.meta.url)
    for (const [file, text] of Object.entries(projectSkeleton("acme", { sdkVersion: SDK_VERSION, cliVersion: "dev", port: 3000 })))
      expect(readFileSync(new URL(file, dir), "utf8"), file).toBe(text)
  })
})
