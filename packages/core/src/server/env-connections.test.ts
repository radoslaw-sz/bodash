import { describe, expect, it } from "vitest"
import { StoreReadOnlyError } from "../store"
import { createEnvConnectionStore, parseEnvConnections } from "./env-connections"

const SECRET = "ghp_SECRETVALUE123"

describe("connections from env", () => {
  it("serves the listed connections and refuses writes", async () => {
    const s = createEnvConnectionStore(
      JSON.stringify([
        { id: "github:default", connector: "github", credentials: { token: SECRET } },
        { id: "vercel:acme", connector: "vercel", name: "Acme", credentials: { token: "v" } },
      ]),
    )
    expect(s.readOnly).toMatch(/BODASH_CONNECTIONS/)
    expect((await s.list("github")).map((c) => c.id)).toEqual(["github:default"])
    expect(await s.get("vercel:acme")).toMatchObject({ name: "Acme" })
    expect(await s.configuredConnectorIds()).toEqual(new Set(["github", "vercel"]))
    await expect(s.save({ id: "github:x", connector: "github", credentials: {} })).rejects.toBeInstanceOf(StoreReadOnlyError)
    await expect(s.delete("github:default")).rejects.toBeInstanceOf(StoreReadOnlyError)
  })

  it("explains bad input without echoing values", () => {
    const cases = [
      `[{"id":"github:default","connector":"github","credentials":{"token":"${SECRET}"}`, // broken JSON
      JSON.stringify([{ id: "Not An Id", connector: "github", credentials: { token: SECRET } }]),
      JSON.stringify([{ id: "github:a", connector: "github", credentials: { token: 42, other: SECRET } }]),
      JSON.stringify([{ id: "vercel:a", connector: "github", credentials: { token: SECRET } }]),
      JSON.stringify([
        { id: "github:a", connector: "github", credentials: { token: SECRET } },
        { id: "github:a", connector: "github", credentials: { token: SECRET } },
      ]),
    ]
    for (const raw of cases) {
      let message = ""
      try {
        parseEnvConnections(raw)
      } catch (err) {
        message = (err as Error).message
      }
      expect(message).toMatch(/BODASH_CONNECTIONS/)
      expect(message).not.toContain(SECRET)
    }
  })
})
