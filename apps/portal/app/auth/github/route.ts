import { looksLikeInvite } from "@bodash/core/server"
import { getAuthConfig } from "@/lib/auth"
import { safeNext } from "@/lib/auth-pages"
import { githubSettings, githubSignInAvailable } from "@/lib/github"
import { flowCookie, startFlow } from "@/lib/github-flow"
import { portalUrl } from "@/lib/gateway"

export const dynamic = "force-dynamic"

const to = (location: string, headers: Record<string, string> = {}) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store", ...headers } })

/** "Sign in with GitHub" (and "Join with GitHub" from an invitation). Public: nobody is signed in yet. */
export async function GET(req: Request) {
  const config = getAuthConfig()
  if (!config.enabled || !(await githubSignInAvailable())) return to("/login")
  const url = new URL(req.url)
  const own = new URL(portalUrl())
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || req.headers.get("host")
  // GitHub comes back to BODASH_URL: the cookie of this round trip must be set there, not on another name of this server.
  if (host && host !== own.host && !url.searchParams.has("at")) {
    url.searchParams.set("at", "1")
    return to(`${own.origin}/auth/github?${url.searchParams}`)
  }
  const invite = url.searchParams.get("invite")
  const settings = (await githubSettings())!
  const flow = startFlow(config.secret, settings, portalUrl(), { purpose: "login", next: safeNext(url.searchParams.get("next")), ...(looksLikeInvite(invite) && { invite }) })
  return to(flow.url, { "set-cookie": flowCookie(flow.cookie, own.protocol === "https:"), "referrer-policy": "no-referrer" })
}
