import { readFileSync } from "node:fs"
import {
  appJwt,
  createSafeFetch,
  DEFAULT_WORKSPACE_ID,
  ENV_HTTP_ALLOW_PRIVATE,
  getEntitlements,
  githubApi,
  githubProviderId,
  keyringFromEnv,
  normalizeGitHubHost,
  parseAllowPrivate,
  type GitHubApi,
} from "@bodash/core/server"
import { createSignInStore, emptyGitHubSignIn, type GitHubOrg, type GitHubSignIn, type SignInStore } from "@bodash/store-postgres"
import { getDb } from "./db"

/**
 * Sign in with GitHub, as this instance is set up (docs/USERS.md): the app from Settings (stored encrypted) or from the
 * environment, the rules from the database, and calls into an organisation with the app's installation token.
 */

const ENV = {
  appId: "BODASH_GITHUB_APP_ID",
  clientId: "BODASH_GITHUB_CLIENT_ID",
  clientSecret: "BODASH_GITHUB_CLIENT_SECRET",
  privateKey: "BODASH_GITHUB_PRIVATE_KEY",
  privateKeyFile: "BODASH_GITHUB_PRIVATE_KEY_FILE",
  url: "BODASH_GITHUB_URL",
  orgs: "BODASH_GITHUB_ORGS",
} as const

export interface GitHubSettings extends Omit<GitHubSignIn, "app" | "disabled" | "pkce"> {
  host: string
  /** What identities are stored under (another host is another provider). */
  provider: string
  appId: string
  clientId: string
  clientSecret: string
  privateKey: string
  slug?: string
  htmlUrl?: string
  callbackUrl?: string
  /** The app comes from the environment: Settings cannot change it. */
  fromEnv: boolean
  disabled: boolean
  pkce: boolean
}

interface GitHubState {
  store?: SignInStore
  fetch: typeof fetch
  tokens: Map<string, { token: string; until: number }>
}
const g = globalThis as { __bodashGitHub?: GitHubState }

function state(): GitHubState {
  if (g.__bodashGitHub) return g.__bodashGitHub
  const db = getDb()
  let guard: ReturnType<typeof createSafeFetch> | undefined
  return (g.__bodashGitHub = {
    store: db && createSignInStore(db, keyringFromEnv()),
    // The same guard as for connectors: a GitHub Enterprise Server on a private network needs BODASH_HTTP_ALLOW_PRIVATE.
    fetch: ((input, init) => (guard ??= createSafeFetch({ allowPrivate: parseAllowPrivate(process.env[ENV_HTTP_ALLOW_PRIVATE]), timeoutMs: 15_000 }))(input as string | URL, init)) as typeof fetch,
    tokens: new Map(),
  })
}

/** Sign-in settings need Postgres, like the accounts they let in. */
export const getSignInStore = () => state().store
export const githubClient = (host: string): GitHubApi => githubApi(host, state().fetch)

/** The app from the environment; a half-set one is an error that names what is missing, never a value. */
export function envGitHubApp(env: NodeJS.ProcessEnv = process.env) {
  if (!env[ENV.appId]) return undefined
  const privateKey = env[ENV.privateKey]?.replace(/\\n/g, "\n") || (env[ENV.privateKeyFile] ? readFileSync(env[ENV.privateKeyFile]!, "utf8") : "")
  const missing = [!env[ENV.clientId] && ENV.clientId, !env[ENV.clientSecret] && ENV.clientSecret, !privateKey && `${ENV.privateKey} (or ${ENV.privateKeyFile})`].filter(Boolean)
  if (missing.length) throw new Error(`${ENV.appId} is set, but ${missing.join(", ")} is missing.`)
  return {
    host: normalizeGitHubHost(env[ENV.url] ?? ""),
    appId: env[ENV.appId]!,
    clientId: env[ENV.clientId]!,
    clientSecret: env[ENV.clientSecret]!,
    privateKey,
    orgs: (env[ENV.orgs] ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  }
}

/** The settings in force, or null when there is no app (or accounts, or GitHub sign-in is not allowed here). */
export async function githubSettings(): Promise<GitHubSettings | null> {
  const store = getSignInStore()
  if (!store || !getEntitlements(DEFAULT_WORKSPACE_ID).signIn.includes("github")) return null
  const env = envGitHubApp()
  const saved = await store.github()
  const config = saved?.config ?? emptyGitHubSignIn()
  const app = env ?? (config.app && saved?.secrets ? { ...config.app, ...saved.secrets } : undefined)
  if (!app) return null
  // Organisations named in the environment are added to what was installed from Settings.
  const orgs: GitHubOrg[] = [...config.orgs]
  for (const login of env?.orgs ?? []) if (!orgs.some((o) => o.login.toLowerCase() === login.toLowerCase())) orgs.push({ login })
  return {
    host: app.host,
    provider: githubProviderId(app.host),
    appId: app.appId,
    clientId: app.clientId,
    clientSecret: app.clientSecret,
    privateKey: app.privateKey,
    ...(!env && { slug: config.app?.slug, htmlUrl: config.app?.htmlUrl, callbackUrl: config.app?.callbackUrl }),
    fromEnv: !!env,
    disabled: !!config.disabled,
    pkce: config.pkce ?? app.host === "https://github.com",
    mode: config.mode,
    defaultRole: config.defaultRole,
    teams: config.teams,
    orgs,
    lastSync: config.lastSync,
  }
}

/** Whether "Sign in with GitHub" is offered: an app, installed somewhere, not switched off. */
export async function githubSignInAvailable(): Promise<boolean> {
  try {
    const s = await githubSettings()
    return !!s && !s.disabled && s.orgs.length > 0
  } catch (e) {
    console.warn(`[bodash] GitHub sign-in is not usable: ${(e as Error).message}`)
    return false
  }
}

/** A token that reads one organisation, from the app's installation there (cached until shortly before it expires). */
export async function installationToken(s: GitHubSettings, org: GitHubOrg): Promise<string> {
  const cache = state().tokens
  const key = `${s.host}|${s.appId}|${org.login.toLowerCase()}`
  const hit = cache.get(key)
  if (hit && hit.until > Date.now()) return hit.token
  const api = githubClient(s.host)
  const jwt = appJwt(s.appId, s.privateKey)
  const id = org.installationId ?? (await api.orgInstallation(jwt, org.login)).id
  const { token, expires_at } = await api.installationToken(jwt, id)
  cache.set(key, { token, until: new Date(expires_at).getTime() - 60_000 })
  return token
}

export const callbackUrl = (bodashUrl: string) => `${bodashUrl.replace(/\/$/, "")}/auth/github/callback`
