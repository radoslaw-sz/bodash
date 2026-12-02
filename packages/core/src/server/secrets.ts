import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto"

/**
 * Encryption of connection credentials stored in a database (docs/DEPLOY.md).
 * AES-256-GCM, a random IV per record, the connection's immutable `uid` as AAD
 * (a ciphertext cannot be moved to another record; renaming a connection's id
 * does not break it). `BODASH_ENCRYPTION_KEY` is the current key,
 * `BODASH_ENCRYPTION_KEYS_OLD` (comma separated) are keys that can still read.
 * Keys are 32 bytes, base64 or 64 hex characters (`openssl rand -base64 32`).
 */

export const ENV_ENCRYPTION_KEY = "BODASH_ENCRYPTION_KEY"
export const ENV_ENCRYPTION_KEYS_OLD = "BODASH_ENCRYPTION_KEYS_OLD"

export interface Keyring {
  /** Key id of the current key — stored next to each ciphertext. */
  currentId: string
  keys: Map<string, Buffer>
}

export interface SealedSecret {
  ct: Buffer
  iv: Buffer
  keyId: string
}

export class SecretsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SecretsError"
  }
}

const keyIdOf = (key: Buffer) => createHash("sha256").update(key).digest("hex").slice(0, 8)

/** Parses one key; the message never contains the value. */
export function parseKey(raw: string, label = ENV_ENCRYPTION_KEY): Buffer {
  const v = raw.trim()
  const key = /^[0-9a-fA-F]{64}$/.test(v) ? Buffer.from(v, "hex") : Buffer.from(v, "base64")
  if (key.length !== 32) throw new SecretsError(`${label} must be 32 bytes (base64 or 64 hex characters), e.g. \`openssl rand -base64 32\``)
  return key
}

export function createKeyring(current: string, old: string[] = []): Keyring {
  const cur = parseKey(current)
  const keys = new Map<string, Buffer>([[keyIdOf(cur), cur]])
  for (const o of old) {
    const k = parseKey(o, ENV_ENCRYPTION_KEYS_OLD)
    keys.set(keyIdOf(k), k)
  }
  return { currentId: keyIdOf(cur), keys }
}

/** Keyring from the environment, or undefined when `BODASH_ENCRYPTION_KEY` is not set. */
export function keyringFromEnv(env: NodeJS.ProcessEnv = process.env): Keyring | undefined {
  const current = env[ENV_ENCRYPTION_KEY]
  if (!current) return undefined
  const old = (env[ENV_ENCRYPTION_KEYS_OLD] ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  return createKeyring(current, old)
}

export function seal(ring: Keyring, uid: string, secrets: Record<string, string>): SealedSecret {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", ring.keys.get(ring.currentId)!, iv)
  cipher.setAAD(Buffer.from(uid))
  const body = Buffer.concat([cipher.update(JSON.stringify(secrets), "utf8"), cipher.final()])
  return { ct: Buffer.concat([body, cipher.getAuthTag()]), iv, keyId: ring.currentId }
}

export function open(ring: Keyring, uid: string, sealed: SealedSecret): Record<string, string> {
  const key = ring.keys.get(sealed.keyId)
  if (!key) throw new SecretsError(`The credentials were encrypted with key ${sealed.keyId}, which is not configured (add it to ${ENV_ENCRYPTION_KEYS_OLD}).`)
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, sealed.iv)
    decipher.setAAD(Buffer.from(uid))
    decipher.setAuthTag(sealed.ct.subarray(sealed.ct.length - 16))
    const plain = Buffer.concat([decipher.update(sealed.ct.subarray(0, sealed.ct.length - 16)), decipher.final()])
    return JSON.parse(plain.toString("utf8")) as Record<string, string>
  } catch {
    throw new SecretsError(`The key does not match the stored credentials (key ${sealed.keyId}). Provide the right ${ENV_ENCRYPTION_KEY} or enter the credentials again.`)
  }
}

/** True when the record was sealed with a key other than the current one (rotation work left). */
export const needsRotation = (ring: Keyring, sealed: Pick<SealedSecret, "keyId">) => sealed.keyId !== ring.currentId
