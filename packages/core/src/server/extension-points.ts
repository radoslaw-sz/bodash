/**
 * Where `ee/` (and later any extension) plugs into the Portal without core
 * importing it. Core defines the point and consults it; whatever is
 * registered is empty in the open-source build. Add a point when the first
 * feature needs it, not before (notifiers and state history will come with
 * the features that use them).
 */

export interface AuthRequest {
  method: string
  pathname: string
  headers: Headers
}

export interface AuthIdentity {
  /** Who this is, for logs and the token/audit trail ("jane@acme.com"). */
  name: string
  /** What they may do: the scopes of `@bodash/core/server` auth (`admin` = all). */
  scopes: readonly string[]
}

/** An extra way to sign in (SSO and the like). Returns null when the request is not theirs — the next provider, then the built-in ones, decide. */
export interface AuthProvider {
  id: string
  authenticate(req: AuthRequest): Promise<AuthIdentity | null>
}

// On globalThis: the proxy and the route handlers are separate bundles of one process and must share the registry.
const g = globalThis as { __bodashAuthProviders?: AuthProvider[] }
const authProviders: AuthProvider[] = (g.__bodashAuthProviders ??= [])

export function registerAuthProvider(provider: AuthProvider): void {
  if (authProviders.some((p) => p.id === provider.id)) throw new Error(`auth provider "${provider.id}" is already registered`)
  authProviders.push(provider)
}

/** For the gate (`apps/portal/lib/auth.ts`): the first provider that recognises the request wins. */
export async function authenticateWithProviders(req: AuthRequest): Promise<AuthIdentity | null> {
  for (const p of authProviders) {
    try {
      const who = await p.authenticate(req)
      if (who) return who
    } catch (e) {
      console.error(`[bodash] auth provider "${p.id}" failed: ${(e as Error).message}`) // a broken provider never opens the door
    }
  }
  return null
}

export const registeredAuthProviders = () => authProviders.map((p) => p.id)
