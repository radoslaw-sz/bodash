import { createPublicKey, sign, verify, createPrivateKey } from "node:crypto"

/**
 * Licence keys for the paid features in `ee/` (open core: the code is public,
 * the licence is commercial, the features are unlocked by a key). Ed25519,
 * verified offline against the public key compiled into the Portal
 * (`license-key.ts`), so a customer's instance never calls home for it. The
 * server decides (`hasFeature`); the UI only hides things.
 *
 * Format: `bdsh_lic_<base64url(payload JSON)>.<base64url(signature)>`.
 * An expired key does not stop the instance: the feature turns read-only
 * (`featureAccess` → "read-only"), the data stays and stays visible.
 */

export const ENV_LICENSE_KEY = "BODASH_LICENSE_KEY"
export const LICENSE_PREFIX = "bdsh_lic_"

export interface LicensePayload {
  customer: string
  features: string[]
  /** Issued / expires, Unix seconds. */
  iat: number
  exp: number
}

export type LicenseState =
  | { status: "none" }
  | { status: "valid"; payload: LicensePayload }
  | { status: "expired"; payload: LicensePayload }
  | { status: "invalid"; reason: string }

export type FeatureAccess = "on" | "read-only" | "off"

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url")

export function verifyLicense(key: string | undefined, publicKeyPem: string, now = Date.now()): LicenseState {
  if (!key?.trim()) return { status: "none" }
  const k = key.trim()
  if (!k.startsWith(LICENSE_PREFIX)) return { status: "invalid", reason: `not a BoDash licence key (expected ${LICENSE_PREFIX}…)` }
  const [body, sig] = k.slice(LICENSE_PREFIX.length).split(".")
  if (!body || !sig) return { status: "invalid", reason: "malformed licence key" }
  if (!publicKeyPem.trim()) return { status: "invalid", reason: "this build has no licence public key (see scripts/license-keygen.mjs)" }
  let ok = false
  try {
    ok = verify(null, Buffer.from(body), createPublicKey(publicKeyPem), Buffer.from(sig, "base64url"))
  } catch {
    return { status: "invalid", reason: "the licence key could not be verified" }
  }
  if (!ok) return { status: "invalid", reason: "the licence signature does not match" }
  let payload: LicensePayload
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as LicensePayload
  } catch {
    return { status: "invalid", reason: "malformed licence payload" }
  }
  if (typeof payload.customer !== "string" || !Array.isArray(payload.features) || typeof payload.exp !== "number") return { status: "invalid", reason: "malformed licence payload" }
  return payload.exp * 1000 > now ? { status: "valid", payload } : { status: "expired", payload }
}

/** Issues a key (the maintainer's tool, `scripts/issue-license.mjs`; also used by tests). */
export function signLicense(payload: LicensePayload, privateKeyPem: string): string {
  const body = b64(JSON.stringify(payload))
  return `${LICENSE_PREFIX}${body}.${b64(sign(null, Buffer.from(body), createPrivateKey(privateKeyPem)))}`
}

export function featureAccess(state: LicenseState, feature: string): FeatureAccess {
  if (state.status !== "valid" && state.status !== "expired") return "off"
  if (!state.payload.features.includes(feature) && !state.payload.features.includes("*")) return "off"
  return state.status === "valid" ? "on" : "read-only"
}

// ---- the process's licence ---------------------------------------------------------------

// On globalThis: start-up (instrumentation), the proxy and the route handlers are separate bundles of one process and must see the same licence.
const g = globalThis as { __bodashLicense?: LicenseState }

/** Set once at start-up from `BODASH_LICENSE_KEY`. */
export const setLicense = (state: LicenseState) => void (g.__bodashLicense = state)
export const getLicense = (): LicenseState => g.__bodashLicense ?? { status: "none" }
/** May this feature be used (and written to) right now? Server-side only. */
export const hasFeature = (feature: string) => featureAccess(getLicense(), feature) === "on"
/** "read-only" after the key expired: show what exists, add nothing new. */
export const featureMode = (feature: string) => featureAccess(getLicense(), feature)
