"use server"

import { revalidatePath } from "next/cache"
import { parseScopes, DEFAULT_TOKEN_SCOPES } from "@bodash/core/server"
import { getTokenStore } from "@/lib/auth"

export interface CreateTokenState {
  secret?: string
  name?: string
  error?: string
}

/** Creates an API token. The secret is returned once, never stored. Reachable only with the admin session (the proxy gates pages). */
export async function createToken(_prev: CreateTokenState, formData: FormData): Promise<CreateTokenState> {
  const tokens = getTokenStore()
  if (!tokens) return { error: "API tokens need the Postgres store (BODASH_DATABASE_URL)." }
  const name = String(formData.get("name") ?? "").trim()
  if (!name) return { error: "Give the token a name, e.g. the machine it is for." }
  try {
    const scopes = formData.getAll("scope").length ? parseScopes(formData.getAll("scope").join(",")) : DEFAULT_TOKEN_SCOPES
    const { secret } = await tokens.create(name, scopes)
    revalidatePath("/tokens")
    return { secret, name }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

export async function revokeToken(formData: FormData) {
  await getTokenStore()?.revoke(String(formData.get("id")))
  revalidatePath("/tokens")
}
