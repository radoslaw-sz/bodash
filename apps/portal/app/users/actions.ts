"use server"

import { revalidatePath } from "next/cache"
import { isRole } from "@bodash/core/server"
import { UserError } from "@bodash/store-postgres"
import { requireRole } from "@/lib/actor"
import { clearMemberCache, getUserStore } from "@/lib/auth"
import { portalUrl } from "@/lib/gateway"
import { storeActor, userRules } from "@/lib/users"

export interface UserActionState {
  error?: string
  ok?: string
  /** A one-time link to hand over (invitation or password reset). */
  link?: string
}

function users() {
  const u = getUserStore()
  if (!u) throw new UserError("Accounts need BoDash to run with Postgres (BODASH_DATABASE_URL).", "conflict")
  return u
}

const fail = (e: unknown): UserActionState => {
  if (e instanceof UserError) return { error: e.message }
  throw e
}

/** Invites someone: a role and, optionally, their email (then it is trusted and fixed). The link is shown once. */
export async function inviteMember(_prev: UserActionState, formData: FormData): Promise<UserActionState> {
  const actor = await requireRole("admin")
  try {
    const role = String(formData.get("role"))
    if (!isRole(role)) return { error: "Pick a role." }
    const email = String(formData.get("email") ?? "").trim() || undefined
    const store = users()
    const a = storeActor(actor)
    const { invite, secret } = await store.invites.create(a, { role, email })
    await store.audit.record({ actorId: a.id, action: "invite.create", target: invite.id, data: { role, email: email ?? null } })
    revalidatePath("/users")
    return { link: `${portalUrl()}/invite/${secret}`, ok: `Invitation for ${email ?? "anyone with the link"} as ${role}, valid 7 days.` }
  } catch (e) {
    return fail(e)
  }
}

/** One action for the buttons of a member's row: `intent` = role | disable | enable | reset | follow. */
export async function memberAction(_prev: UserActionState, formData: FormData): Promise<UserActionState> {
  const actor = await requireRole("admin")
  try {
    const store = users()
    const a = storeActor(actor)
    const userId = String(formData.get("userId"))
    const intent = String(formData.get("intent"))
    if (intent === "role") {
      const role = String(formData.get("role"))
      if (!isRole(role)) return { error: "Pick a role." }
      const before = await store.get(userId)
      const m = await store.setRole(a, userId, role, userRules())
      if (before?.role !== m.role) await store.audit.record({ actorId: a.id, action: "user.role", target: userId, data: { from: before?.role, to: m.role } })
      clearMemberCache(userId)
      revalidatePath("/users")
      return { ok: `${m.name} is now ${m.role}.` }
    }
    if (intent === "disable" || intent === "enable") {
      const m = await store.setDisabled(a, userId, intent === "disable", userRules())
      await store.audit.record({ actorId: a.id, action: `user.${intent}`, target: userId })
      clearMemberCache(userId)
      revalidatePath("/users")
      return { ok: `${m.name} is ${m.disabled ? "disabled" : "enabled"}.` }
    }
    if (intent === "follow") {
      const m = await store.followProvider(a, userId)
      await store.audit.record({ actorId: a.id, action: "user.role-source", target: userId, data: { source: "sso" } })
      clearMemberCache(userId)
      revalidatePath("/users")
      return { ok: `GitHub manages ${m.name}'s role again; it applies at their next sign-in or the next check.` }
    }
    if (intent === "reset") {
      const { secret, invite } = await store.invites.create(a, { kind: "reset", userId })
      await store.audit.record({ actorId: a.id, action: "user.reset-link", target: userId, data: { invite: invite.id } })
      return { link: `${portalUrl()}/invite/${secret}`, ok: "Send this link to the person; it sets a new password and ends their sessions." }
    }
    return { error: "Unknown action." }
  } catch (e) {
    return fail(e)
  }
}

export async function revokeInvite(formData: FormData) {
  const actor = await requireRole("admin")
  const store = users()
  const id = String(formData.get("id"))
  if (await store.invites.revoke(id)) await store.audit.record({ actorId: storeActor(actor).id, action: "invite.revoke", target: id })
  revalidatePath("/users")
}
