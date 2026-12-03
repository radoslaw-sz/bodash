import { randomBytes } from "node:crypto"

/**
 * The files `bodash init` writes and the edits `upgrade` makes — pure
 * functions, so they are tested without Docker.
 */

export const DEFAULT_IMAGE_ORG = "radoslaw-sz"

export interface Secrets {
  pgPassword: string
  adminPassword: string
  authSecret: string
  encryptionKey: string
}

export const generateSecrets = (): Secrets => ({
  pgPassword: randomBytes(16).toString("hex"),
  adminPassword: randomBytes(15).toString("base64url"),
  authSecret: randomBytes(32).toString("base64"),
  encryptionKey: randomBytes(32).toString("base64"),
})

/** The image tag for a CLI version: a checkout ("dev") has no release, so it follows `latest`. */
export const imageTag = (cliVersion: string) => (cliVersion === "dev" ? "latest" : cliVersion)

export interface EnvOptions {
  url: string
  version: string
  telemetry: boolean
}

export function renderEnv(o: EnvOptions, s: Secrets): string {
  return `# Written by \`bodash init\`. Back this file up SEPARATELY from the database dump:
# the dump without the key cannot be read, the key with the dump is everything an attacker needs.
BODASH_VERSION=${o.version}
BODASH_URL=${o.url}
PG_PASSWORD=${s.pgPassword}
BODASH_ADMIN_PASSWORD=${s.adminPassword}
BODASH_AUTH_SECRET=${s.authSecret}
BODASH_ENCRYPTION_KEY=${s.encryptionKey}
# While rotating the key: the previous one(s), comma separated (docs/DEPLOY.md).
# BODASH_ENCRYPTION_KEYS_OLD=
BODASH_TELEMETRY=${o.telemetry ? "1" : "0"}
`
}

export function renderCompose(port: number): string {
  return `# Written by \`bodash init\`. The port is published on loopback only: put a TLS
# reverse proxy in front before you change that.
services:
  app:
    image: ghcr.io/\${BODASH_IMAGE_ORG:-${DEFAULT_IMAGE_ORG}}/bodash:\${BODASH_VERSION:-latest}
    restart: unless-stopped
    env_file: .env
    environment:
      BODASH_DATABASE_URL: postgres://bodash:\${PG_PASSWORD}@db:5432/bodash
    ports: ["127.0.0.1:${port}:3000"]
    depends_on:
      db: { condition: service_healthy }

  db:
    image: postgres:16
    restart: unless-stopped
    environment:
      POSTGRES_USER: bodash
      POSTGRES_PASSWORD: \${PG_PASSWORD}
      POSTGRES_DB: bodash
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U bodash"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  pgdata: {}
`
}

/** `KEY=value` lines (comments and blanks skipped). */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
    if (m) out[m[1]!] = m[2]!
  }
  return out
}

/** Sets (or appends) one variable, leaving everything else — comments included — as it was. */
export function setEnvVar(text: string, key: string, value: string): string {
  const re = new RegExp(`^${key}=.*$`, "m")
  return re.test(text) ? text.replace(re, `${key}=${value}`) : `${text.replace(/\n?$/, "\n")}${key}=${value}\n`
}

/**
 * The organization of an image the user built themselves (BODASH_IMAGE_ORG other than BoDash's), e.g. one
 * with their own connectors (docs/DEPLOY.md › Extensions) — undefined for the official image. `upgrade` must
 * not move such an instance to the official image: that would drop their extension without a word.
 */
export function customImageOrg(env: Record<string, string>): string | undefined {
  const org = env.BODASH_IMAGE_ORG?.trim()
  return org && org !== DEFAULT_IMAGE_ORG ? org : undefined
}

export const publicUrl = (port: number) => `http://localhost:${port}`

export function mcpAddCommand(o: { url: string; token: string; cliVersion: string }): string {
  const pkg = o.cliVersion === "dev" ? "@bodash-app/cli" : `@bodash-app/cli@${o.cliVersion}`
  return `claude mcp add bodash -e BODASH_URL=${o.url} -e BODASH_TOKEN=${o.token} -- npx -y ${pkg} mcp`
}

/** What the daily anonymous ping contains, in words — shown by `init` before it asks (docs/TELEMETRY.md). */
export const TELEMETRY_SUMMARY = [
  "a random instance id (not derived from anything about you)",
  "the BoDash version",
  "counts: repositories, views, connections per built-in integration (e.g. github: 1)",
  "nothing else: no names, URLs, repository names, credentials or IP addresses are stored",
]
