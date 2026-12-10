import { cache } from "react"
import { cookies, headers } from "next/headers"
import { SESSION_COOKIE, type Role } from "@bodash/core/server"
import { authorize, roleAtLeast, type PortalActor } from "./auth"

/**
 * Who is acting, for server components and server actions (route handlers use `authorize(requestInfo(req))`).
 * Nothing is passed from the proxy: the actor is worked out again from the cookie, memoised per request, so there is no
 * header to forge or replay and a path the proxy does not cover gets the same answer.
 */
export const currentActor = cache(async (): Promise<PortalActor | null> => {
  const [h, c] = await Promise.all([headers(), cookies()])
  const d = await authorize({ method: "POST", pathname: "/", cookie: c.get(SESSION_COOKIE)?.value, authorization: h.get("authorization"), headers: h })
  return d.ok ? d.actor : null
})

/** A role is missing: HTTP 403 for a route, a message for a form. */
export class ForbiddenError extends Error {
  readonly status = 403
  constructor(message: string) {
    super(message)
    this.name = "ForbiddenError"
  }
}

/** The first line of every server action: the signed-in actor must hold at least `min`. */
export async function requireRole(min: Role): Promise<PortalActor> {
  const actor = await currentActor()
  if (!actor) throw new ForbiddenError("Sign in required.")
  if (!roleAtLeast(actor.role, min)) throw new ForbiddenError(`This needs the ${min} role${actor.role === "break-glass" ? "" : ` (yours is ${actor.role})`}.`)
  return actor
}

/** For pages: whether the viewer of this request may do what `min` allows (hide what they could not use). */
export async function can(min: Role): Promise<boolean> {
  const actor = await currentActor()
  return !!actor && roleAtLeast(actor.role, min)
}
