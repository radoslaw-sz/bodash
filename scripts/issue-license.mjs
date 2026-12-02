#!/usr/bin/env node
// Issues a licence key (the maintainer's tool).
//   node scripts/issue-license.mjs --key ~/secure/bodash-license.pem --customer "Acme Inc" --features sso,slack --days 365
// Features: a comma list, or "*" for all. Prints the key; send it to the customer (BODASH_LICENSE_KEY).
import { createPrivateKey, sign } from "node:crypto"
import { readFileSync } from "node:fs"
import { parseArgs } from "node:util"

const { values } = parseArgs({ options: { key: { type: "string" }, customer: { type: "string" }, features: { type: "string" }, days: { type: "string", default: "365" } } })
if (!values.key || !values.customer || !values.features) {
  console.error('usage: node scripts/issue-license.mjs --key <private.pem> --customer "<name>" --features a,b|* [--days 365]')
  process.exit(1)
}
const days = Number(values.days)
if (!Number.isFinite(days) || days <= 0) {
  console.error("--days must be a positive number")
  process.exit(1)
}
const now = Math.floor(Date.now() / 1000)
const payload = { customer: values.customer, features: values.features.split(",").map((s) => s.trim()).filter(Boolean), iat: now, exp: now + Math.round(days * 86400) }
const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
const sig = sign(null, Buffer.from(body), createPrivateKey(readFileSync(values.key))).toString("base64url")
console.log(`bdsh_lic_${body}.${sig}`)
console.error(`licence for ${payload.customer}: ${payload.features.join(", ")} until ${new Date(payload.exp * 1000).toISOString().slice(0, 10)}`)
