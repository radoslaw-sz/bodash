import { randomBytes } from "node:crypto"
import { describe, expect, it } from "vitest"
import { createKeyring, keyringFromEnv, needsRotation, open, parseKey, seal, SecretsError } from "./secrets"

const k = () => randomBytes(32).toString("base64")

describe("secrets", () => {
  it("round-trips and uses a fresh IV each time", () => {
    const ring = createKeyring(k())
    const a = seal(ring, "uid-1", { token: "ghp_x" })
    const b = seal(ring, "uid-1", { token: "ghp_x" })
    expect(a.iv.equals(b.iv)).toBe(false)
    expect(open(ring, "uid-1", a)).toEqual({ token: "ghp_x" })
  })

  it("binds the ciphertext to its uid (AAD)", () => {
    const ring = createKeyring(k())
    const s = seal(ring, "uid-1", { token: "x" })
    expect(() => open(ring, "uid-2", s)).toThrow(SecretsError)
  })

  it("rejects a wrong key without leaking secrets", () => {
    const s = seal(createKeyring(k()), "u", { token: "very-secret" })
    try {
      open(createKeyring(k()), "u", s)
      expect.unreachable()
    } catch (e) {
      expect((e as Error).message).not.toContain("very-secret")
    }
  })

  it("reads with an old key and reports rotation", () => {
    const oldKey = k()
    const s = seal(createKeyring(oldKey), "u", { a: "1" })
    const ring = createKeyring(k(), [oldKey])
    expect(open(ring, "u", s)).toEqual({ a: "1" })
    expect(needsRotation(ring, s)).toBe(true)
    expect(needsRotation(ring, seal(ring, "u", {}))).toBe(false)
  })

  it("accepts hex keys and refuses short ones", () => {
    expect(parseKey(randomBytes(32).toString("hex")).length).toBe(32)
    expect(() => parseKey("short")).toThrow(/32 bytes/)
  })

  it("reads the keyring from env, undefined without a key", () => {
    expect(keyringFromEnv({})).toBeUndefined()
    expect(keyringFromEnv({ BODASH_ENCRYPTION_KEY: k() })).toBeDefined()
  })
})
