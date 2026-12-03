import { createHash, createHmac } from "node:crypto"

/**
 * AWS Signature Version 4 for a plain `fetch` (docs.aws.amazon.com › IAM › Create a signed AWS API request): no SDK,
 * so every request still goes through `ctx.http`. Only what the connector needs — header-based signing of a request
 * whose path is `/` (the JSON and Query protocols); S3 and presigned URLs are out of scope.
 */

export interface SignInput {
  method: string
  url: URL
  /** Headers to send (and sign): content-type, x-amz-target, … — `host` and `x-amz-date` are added here. */
  headers: Record<string, string>
  body: string
  /** Signing name of the service: `codepipeline`, `ecs`, `monitoring`. */
  service: string
  region: string
  accessKeyId: string
  secretAccessKey: string
  sessionToken?: string
  now: Date
}

const sha256 = (data: string) => createHash("sha256").update(data, "utf8").digest("hex")
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data, "utf8").digest()
/** RFC 3986 encoding as AWS wants it: everything but `A-Za-z0-9-_.~`. */
const encode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

/** Pairs ordered by name (then value) in code-point order, as the canonical request wants. */
const byName = (pairs: (readonly [string, string])[]) => [...pairs].sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0))

/** The request's headers plus `x-amz-date`, `x-amz-security-token` (when a session token is used) and `authorization`. `host` is signed but left to fetch. */
export function signRequest(i: SignInput): Record<string, string> {
  const amzDate = i.now.toISOString().replace(/[:-]|\.\d{3}/g, "")
  const day = amzDate.slice(0, 8)
  const headers: Record<string, string> = { ...i.headers, "x-amz-date": amzDate }
  if (i.sessionToken) headers["x-amz-security-token"] = i.sessionToken

  const signed = byName([["host", i.url.host], ...Object.entries(headers)].map(([k, v]) => [k!.toLowerCase(), v!.trim().replace(/\s+/g, " ")] as const))
  const signedHeaders = signed.map(([k]) => k).join(";")
  // Non-S3 services: every path segment is encoded twice.
  const path = i.url.pathname.split("/").map((s) => encode(encode(decodeURIComponent(s)))).join("/") || "/"
  const query = byName([...i.url.searchParams].map(([k, v]) => [encode(k), encode(v)] as const)).map(([k, v]) => `${k}=${v}`).join("&")
  const canonical = [i.method.toUpperCase(), path, query, signed.map(([k, v]) => `${k}:${v}\n`).join(""), signedHeaders, sha256(i.body)].join("\n")

  const scope = `${day}/${i.region}/${i.service}/aws4_request`
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n")
  const key = hmac(hmac(hmac(hmac(`AWS4${i.secretAccessKey}`, day), i.region), i.service), "aws4_request")
  const signature = createHmac("sha256", key).update(toSign, "utf8").digest("hex")
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${i.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  return headers
}
