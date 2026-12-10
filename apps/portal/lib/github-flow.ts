import { authorizeUrl, randomState, signBlob } from "@bodash/core/server"
import { callbackUrl, type GitHubSettings } from "./github"

/** The round trip to GitHub: a signed cookie remembers what it was for, and `state` ties the answer to this browser. */
export const FLOW_COOKIE = "bodash_github"
export const FLOW_TTL_MS = 10 * 60_000
export const FLOW_PATH = "/auth/github"
/** Proof of a fresh GitHub sign-in, which lets an account without a password set one (no mail server to confirm by). */
export const SET_PASSWORD_COOKIE = "bodash_set_password"

export interface Flow {
  state: string
  verifier?: string
  purpose: "login" | "link" | "set-password"
  next?: string
  /** An invitation being accepted. */
  invite?: string
  /** Who asked (link, set-password): the answer must reach the same signed-in person. */
  userId?: string
}

export function startFlow(secret: string, settings: GitHubSettings, bodashUrl: string, what: Omit<Flow, "state" | "verifier">) {
  const flow: Flow = { ...what, state: randomState(), ...(settings.pkce && { verifier: randomState() + randomState() }) }
  return {
    cookie: signBlob(secret, "github-oauth", flow, FLOW_TTL_MS),
    url: authorizeUrl({ host: settings.host, clientId: settings.clientId, redirectUri: callbackUrl(bodashUrl), state: flow.state, verifier: flow.verifier }),
  }
}

export const flowCookie = (value: string, secure: boolean, maxAge = FLOW_TTL_MS / 1000) => `${FLOW_COOKIE}=${value}; Path=${FLOW_PATH}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`
