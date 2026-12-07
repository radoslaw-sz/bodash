import net from "node:net"
import { afterEach, describe, expect, it } from "vitest"
import { defaultInstanceDir, freePort, instanceDir } from "./install"

const servers: net.Server[] = []
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))))
})
const listen = (port: number) =>
  new Promise<void>((resolve, reject) => {
    const s = net.createServer().once("error", reject)
    servers.push(s)
    s.listen(port, "127.0.0.1", () => resolve())
  })

describe("freePort", () => {
  it("skips a port someone listens on, and the ones asked to skip", async () => {
    await listen(39400)
    expect(await freePort(39400)).toBe(39401)
    expect(await freePort(39400, [39401])).toBe(39402)
  })
})

describe("instance directory", () => {
  it("defaults to BODASH_HOME, else ~/.bodash — never the current directory", () => {
    const before = process.env.BODASH_HOME
    try {
      process.env.BODASH_HOME = "/tmp/somewhere"
      expect(defaultInstanceDir()).toBe("/tmp/somewhere")
      delete process.env.BODASH_HOME
      expect(defaultInstanceDir()).toMatch(/[/\\]\.bodash$/)
      expect(instanceDir({ cwd: "/nonexistent/repo", log: () => {} })).toBe(defaultInstanceDir())
      expect(instanceDir({ cwd: "/nonexistent/repo", dir: "x", log: () => {} })).toBe("/nonexistent/repo/x")
    } finally {
      if (before === undefined) delete process.env.BODASH_HOME
      else process.env.BODASH_HOME = before
    }
  })
})
