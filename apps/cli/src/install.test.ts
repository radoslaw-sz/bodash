import net from "node:net"
import { afterEach, describe, expect, it } from "vitest"
import { freePort } from "./install"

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
