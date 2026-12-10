/**
 * Where an extension plugs into the Portal without core importing it. Core
 * defines the point and consults it; nothing is registered by default. Add a
 * point when the first feature needs it, not before (notifiers and state
 * history will come with the features that use them).
 */

export interface AuthRequest {
  method: string
  pathname: string
  headers: Headers
}

export interface AuthIdentity {
  /** Who this is, for logs and the token/audit trail ("jane@acme.com"). */
  name: string
  /** For linking to an account: the provider's own id and name, a stable `subject` (never a login that can change), and the email with whether the provider vouches for it. */
  provider?: string
  subject?: string
  email?: string
  emailVerified?: boolean
  groups?: readonly string[]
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

// ── Entitlements ──────────────────────────────────────────────────────────

/** What a workspace may use (docs/USERS.md). Core answers with the defaults; a registered function may override them. */
export interface Entitlements {
  /** Seats = editors and above (`countsAsSeat`). */
  maxEditors: number
  /** Ways to sign in besides the instance password. */
  signIn: ("password" | "github" | "oidc")[]
  /** Days the audit log is kept. */
  auditRetentionDays: number
}

export const DEFAULT_ENTITLEMENTS: Entitlements = { maxEditors: Number.POSITIVE_INFINITY, signIn: ["password", "github"], auditRetentionDays: 90 }

const ge = globalThis as { __bodashEntitlements?: { fn?: (workspaceId: string) => Partial<Entitlements> } }
const entitlementSource = (ge.__bodashEntitlements ??= {})

/** One function decides, so nothing else needs its own check. Registered once. */
export function registerEntitlements(fn: (workspaceId: string) => Partial<Entitlements>): void {
  if (entitlementSource.fn) throw new Error("entitlements are already registered")
  entitlementSource.fn = fn
}

export const getEntitlements = (workspaceId: string): Entitlements => ({ ...DEFAULT_ENTITLEMENTS, ...entitlementSource.fn?.(workspaceId) })
