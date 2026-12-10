"use server"

import { revalidatePath } from "next/cache"
import { DEFAULT_TOKEN_SCOPES, effectiveScopes, parseScopes } from "@bodash/core/server"
import { getTokenStore } from "@/lib/auth"
import { requireRole, ForbiddenError } from "@/lib/actor"
import { roleAtLeast } from "@/lib/auth"

export interface CreateTokenState {
  secret?: string
  name?: string
  error?: string
}

/**
 * Creates an API token for the person who asks (every role: a token is only ever as strong as its owner's role). The
 * secret is returned once, never stored. Unused for 90 days it stops working, unless "never expires" is ticked.
 */
export async function createToken(_prev: CreateTokenState, formData: FormData): Promise<CreateTokenState> {
  const actor = await requireRole("viewer")
  const tokens = getTokenStore()
  if (!tokens) return { error: "API tokens need the Postgres store (BODASH_DATABASE_URL)." }
  const name = String(formData.get("name") ?? "").trim()
  if (!name) return { error: "Give the token a name, e.g. the machine it is for." }
  try {
    const asked = formData.getAll("scope").length ? parseScopes(formData.getAll("scope").join(",")) : DEFAULT_TOKEN_SCOPES
    const isUser = actor.kind === "user" && actor.id && actor.role !== "break-glass"
    const scopes = isUser ? effectiveScopes(actor.role as never, asked) : asked
    if (!scopes.length) return { error: "None of those scopes is allowed for your role." }
    const { secret } = await tokens.create(name, scopes, { userId: isUser ? actor.id! : undefined, idleTtlDays: formData.get("never") === "1" ? null : undefined })
    revalidatePath("/tokens")
    return { secret, name }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/** Revokes a token: your own, or any when you are an admin. */
export async function revokeToken(formData: FormData) {
  const actor = await requireRole("viewer")
  const store = getTokenStore()
  if (!store) return
  const id = String(formData.get("id"))
  if (roleAtLeast(actor.role, "admin")) await store.revoke(id)
  else if (actor.kind === "user" && actor.id) {
    if (!(await store.revoke(id, actor.id))) throw new ForbiddenError("That is not your token.")
  } else throw new ForbiddenError("That is not your token.")
  revalidatePath("/tokens")
}
