import { DEFAULT_WORKSPACE_ID, getEntitlements } from "@bodash/core/server"
import { breakGlassActor, type Actor, type Rules } from "@bodash/store-postgres"
import { ForbiddenError } from "./actor"
import { getBreakGlassMode, type PortalActor } from "./auth"

/** What the account rules depend on in this instance: the seat limit and whether the instance password can still sign in. */
export const userRules = (): Rules => ({ maxEditors: getEntitlements(DEFAULT_WORKSPACE_ID).maxEditors, requireOwner: getBreakGlassMode() === "off" })

/** The actor as the user store knows it. A provider without an account has no id and manages nobody. */
export function storeActor(a: PortalActor): Actor {
  if (a.kind === "break-glass" || a.kind === "auth-off") return breakGlassActor()
  if ((a.kind === "user" || a.kind === "token") && a.id && a.role !== "break-glass") return { id: a.id, role: a.role }
  throw new ForbiddenError("This sign-in has no account here, so it cannot manage people.")
}
