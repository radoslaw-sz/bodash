"use server"

import { revalidatePath } from "next/cache"
import { cookies, headers } from "next/headers"
import { hashPassword, nameProblem, passwordProblem, verifyPassword } from "@bodash/core/server"
import { UserError } from "@bodash/store-postgres"
import { requireRole } from "@/lib/actor"
import { clearMemberCache, getAuthConfig, getLoginLimiter, getUserStore, recordAudit, type PortalActor } from "@/lib/auth"
import { sessionCookie } from "@/lib/auth-pages"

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
