import { NextRequest } from "next/server"
import { describe, expect, it } from "vitest"
import { POST } from "../app/api/auth/logout/route"
import { proxy } from "../proxy"

const url = "http://bodash.test/api/auth/logout"
const post = (headers: Record<string, string> = {}) => new NextRequest(url, { method: "POST", headers })

describe("signing out", () => {
  it("passes the gate without any role", async () => {
    expect((await proxy(post())).headers.get("x-middleware-next")).toBe("1")
  })

  it("clears the session", async () => {
    const res = await POST(post({ "sec-fetch-site": "same-origin" }))
    expect(res.status).toBe(303)
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
  })

  it("is refused from another site", async () => {
    expect((await POST(post({ "sec-fetch-site": "cross-site" }))).status).toBe(403)
  })
})
