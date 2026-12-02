import { generateKeyPairSync } from "node:crypto"
import { describe, expect, it } from "vitest"
import { featureAccess, hasFeature, setLicense, signLicense, verifyLicense, type LicensePayload } from "./license"

const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  return { pub: publicKey.export({ type: "spki", format: "pem" }).toString(), priv: privateKey.export({ type: "pkcs8", format: "pem" }).toString() }
}
const NOW = Date.UTC(2026, 5, 1)
const payload = (over: Partial<LicensePayload> = {}): LicensePayload => ({ customer: "Acme", features: ["sso", "slack"], iat: NOW / 1000 - 86400, exp: NOW / 1000 + 86400 * 30, ...over })

describe("licence keys", () => {
  const { pub, priv } = pair()

  it("verify offline: valid, expired and none", () => {
    expect(verifyLicense(undefined, pub, NOW)).toEqual({ status: "none" })
    expect(verifyLicense("  ", pub, NOW)).toEqual({ status: "none" })
    expect(verifyLicense(signLicense(payload(), priv), pub, NOW)).toMatchObject({ status: "valid", payload: { customer: "Acme" } })
    expect(verifyLicense(signLicense(payload({ exp: NOW / 1000 - 1 }), priv), pub, NOW)).toMatchObject({ status: "expired" })
  })

  it("reject a key signed by someone else, tampered with, or malformed", () => {
    const key = signLicense(payload(), priv)
    expect(verifyLicense(key, pair().pub, NOW)).toMatchObject({ status: "invalid", reason: expect.stringMatching(/signature/) })
    const [body, sig] = key.split(".")
    const forged = Buffer.from(JSON.stringify(payload({ features: ["*"], exp: NOW / 1000 + 1e9 }))).toString("base64url")
    expect(verifyLicense(`${body!.slice(0, 9)}${forged}.${sig}`, pub, NOW).status).toBe("invalid")
    expect(verifyLicense("hello", pub, NOW)).toMatchObject({ status: "invalid" })
    expect(verifyLicense("bdsh_lic_abc", pub, NOW)).toMatchObject({ status: "invalid" })
  })

  it("validate nothing while the build has no public key", () => {
    expect(verifyLicense(signLicense(payload(), priv), "", NOW)).toMatchObject({ status: "invalid", reason: expect.stringMatching(/no licence public key/) })
  })

  it("turn a feature on, read-only after expiry, off when not licensed", () => {
    const valid = verifyLicense(signLicense(payload(), priv), pub, NOW)
    const expired = verifyLicense(signLicense(payload({ exp: NOW / 1000 - 1 }), priv), pub, NOW)
    expect(featureAccess(valid, "sso")).toBe("on")
    expect(featureAccess(valid, "history")).toBe("off")
    expect(featureAccess(expired, "sso")).toBe("read-only")
    expect(featureAccess({ status: "none" }, "sso")).toBe("off")
    expect(featureAccess(verifyLicense(signLicense(payload({ features: ["*"] }), priv), pub, NOW), "anything")).toBe("on")
  })

  it("hasFeature follows the process's licence and is off by default", () => {
    expect(hasFeature("sso")).toBe(false)
    setLicense(verifyLicense(signLicense(payload(), priv), pub, NOW))
    expect(hasFeature("sso")).toBe(true)
    expect(hasFeature("history")).toBe(false)
    setLicense({ status: "none" })
  })
})
