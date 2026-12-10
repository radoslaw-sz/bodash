"use server"

import { revalidatePath } from "next/cache"
import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"
import { hashPassword, nameProblem, passwordProblem, readBlob, verifyPassword } from "@bodash/core/server"
import { UserError } from "@bodash/store-postgres"
import { requireRole } from "@/lib/actor"
import { clearMemberCache, getAuthConfig, getLoginLimiter, getUserStore, recordAudit, type PortalActor } from "@/lib/auth"
import { sessionCookie } from "@/lib/auth-pages"
import { githubSettings, githubSignInAvailable } from "@/lib/github"
import { FLOW_COOKIE, FLOW_PATH, FLOW_TTL_MS, SET_PASSWORD_COOKIE, startFlow, type Flow } from "@/lib/github-flow"
import { portalUrl } from "@/lib/gateway"

export interface AccountState {
  error?: string
  ok?: string
}

/** Only a person with an account has one to change, and only their own: the id comes from the session, never the form. */
function own(actor: PortalActor) {
  const users = getUserStore()
  if (!users || actor.kind !== "user" || !actor.id) throw new UserError("Only a personal account can be changed here.")
  return { users, id: actor.id }
}

const fail = (e: unknown): AccountState => {
  if (e instanceof UserError) return { error: e.message }
  throw e
}

/** A new `session_version` ended every session, this one included: give this browser a cookie of the new version. */
async function keepThisSession(userId: string, version: number) {
  clearMemberCache(userId)
  const config = getAuthConfig()
  if (!config.enabled) return
  const c = sessionCookie(await headers(), config.secret, { u: userId, v: String(version) })
  ;(await cookies()).set(c.name, c.value, c.options)
}

export async function changeName(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const actor = await requireRole("viewer")
  try {
    const { users, id } = own(actor)
    const name = String(formData.get("name") ?? "").trim()
    const problem = nameProblem(name)
    if (problem) return { error: problem }
    await users.setName(id, name)
    clearMemberCache(id)
    await recordAudit(id, "user.name", id)
    revalidatePath("/", "layout")
    return { ok: "Saved." }
  } catch (e) {
    return fail(e)
  }
}

export async function changePassword(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const actor = await requireRole("viewer")
  try {
    const { users, id } = own(actor)
    const stored = await users.passwordHashOf(id)
    if (!stored) return { error: "This account has no password to change." }
    // Someone at an unlocked computer must not get to guess for as long as they like.
    const limiter = getLoginLimiter()
    const key = `account|${id}`
    const wait = await limiter.retryAfter(key)
    if (wait > 0) return { error: `Too many attempts. Try again in ${Math.ceil(wait / 60)} min.` }
    if (!(await verifyPassword(String(formData.get("current") ?? ""), stored))) {
      await limiter.fail(key)
      return { error: "That is not your current password." }
    }
    await limiter.succeed(key)
    const next = String(formData.get("password") ?? "")
    const problem = passwordProblem(next)
    if (problem) return { error: problem }
    await keepThisSession(id, await users.setPassword(id, await hashPassword(next)))
    await recordAudit(id, "user.password", id)
    return { ok: "Password changed. Your other sessions are signed out." }
  } catch (e) {
    return fail(e)
  }
}

export async function signOutEverywhere(_prev: AccountState, _formData: FormData): Promise<AccountState> {
  const actor = await requireRole("viewer")
  try {
    const { users, id } = own(actor)
    await keepThisSession(id, await users.endSessions(id))
    await recordAudit(id, "user.sessions-ended", id)
    return { ok: "Your other sessions are signed out. This one stays." }
  } catch (e) {
    return fail(e)
  }
}

/** Off to GitHub and back, for a signed-in person: to link their GitHub account, or to prove it is them. */
async function toGitHub(userId: string, purpose: Extract<Flow["purpose"], "link" | "set-password">): Promise<AccountState> {
  const config = getAuthConfig()
  if (!config.enabled || !(await githubSignInAvailable())) return { error: "GitHub sign-in is not set up here." }
  const h = await headers()
  const own = new URL(portalUrl())
  const host = h.get("x-forwarded-host") ?? h.get("host")
  // GitHub comes back to BODASH_URL, where this browser must already be signed in.
  if (host && host !== own.host) return { error: `Open BoDash at ${own.origin} to do this.` }
  const flow = startFlow(config.secret, (await githubSettings())!, portalUrl(), { purpose, userId })
  ;(await cookies()).set(FLOW_COOKIE, flow.cookie, { path: FLOW_PATH, httpOnly: true, sameSite: "lax", maxAge: FLOW_TTL_MS / 1000, secure: own.protocol === "https:" })
  redirect(flow.url)
}

export async function linkGitHub(_prev: AccountState, _formData: FormData): Promise<AccountState> {
  const actor = await requireRole("viewer")
  try {
    return await toGitHub(own(actor).id, "link")
  } catch (e) {
    return fail(e)
  }
}

export async function proveWithGitHub(_prev: AccountState, _formData: FormData): Promise<AccountState> {
  const actor = await requireRole("viewer")
  try {
    return await toGitHub(own(actor).id, "set-password")
  } catch (e) {
    return fail(e)
  }
}

export async function unlinkIdentity(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const actor = await requireRole("viewer")
  try {
    const { users, id } = own(actor)
    if (!(await users.passwordHashOf(id))) return { error: "Set a password first: GitHub is the only way into this account." }
    const provider = String(formData.get("provider"))
    if (await users.identities.unlink(provider, id)) {
      await recordAudit(id, "identity.unlink", id, { provider })
      clearMemberCache(id)
    }
    revalidatePath("/account")
    return { ok: "Unlinked." }
  } catch (e) {
    return fail(e)
  }
}

/** A first password for an account that only signs in elsewhere: it just proved itself there (a short-lived cookie). */
export async function setFirstPassword(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const actor = await requireRole("viewer")
  try {
    const { users, id } = own(actor)
    const config = getAuthConfig()
    const jar = await cookies()
    const proof = config.enabled ? readBlob<{ userId: string }>(config.secret, "set-password", jar.get(SET_PASSWORD_COOKIE)?.value) : null
    if (proof?.userId !== id) return { error: "Confirm with GitHub again: that took too long." }
    if (await users.passwordHashOf(id)) return { error: "This account already has a password." }
    const next = String(formData.get("password") ?? "")
    const problem = passwordProblem(next)
    if (problem) return { error: problem }
    await keepThisSession(id, await users.setPassword(id, await hashPassword(next)))
    jar.delete({ name: SET_PASSWORD_COOKIE, path: "/account" })
    await recordAudit(id, "user.password", id, { first: true })
    return { ok: "Password set." }
  } catch (e) {
    return fail(e)
  }
}
