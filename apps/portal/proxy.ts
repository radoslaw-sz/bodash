import { NextResponse, type NextRequest } from "next/server"
import { authorize, roleAtLeast } from "@/lib/auth"

/**
 * The one gate in front of pages and /api (docs/DEPLOY.md, docs/USERS.md). Pages need a signed-in person (any role);
 * /api accepts the session or a bearer token with the scope the request needs, limited to the role of its owner.
 * Public: the login page, invitations, the GitHub sign-in round trip, signing out (any role must be able to), health, version, and the sandbox assets (a frame on another origin has no
 * session; it only gets the block's compiled code, data goes through its MessagePort).
 *
 * What a role may do is decided where it happens: every server action starts with `requireRole` (a test keeps it so),
 * and the API by scope. Only whole pages for admins are kept out here.
 */
const PUBLIC = /^\/(login|invite\/|auth\/github|api\/(health|version|auth\/logout$)|sandbox\/)/
const ADMIN_PAGES = /^\/(users|settings)(\/|$)/
/** Pages without the app around them (app/layout.tsx): whoever opens them may not be signed in. */
const BARE = /^\/(login|invite\/[^/]+)$/

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  // The one-time link of `bodash open` signs in: that takes a route handler, not the page.
  if (pathname === "/login" && req.nextUrl.searchParams.has("ticket")) {
    const to = req.nextUrl.clone()
    to.pathname = "/login/submit"
    return NextResponse.rewrite(to)
  }
  if (BARE.test(pathname)) {
    const headers = new Headers(req.headers)
    headers.set("x-bodash-bare", "1")
    return NextResponse.next({ request: { headers } })
  }
  if (PUBLIC.test(pathname)) return NextResponse.next()
  const decision = await authorize({ method: req.method, pathname, cookie: req.cookies.get("bodash_session")?.value, authorization: req.headers.get("authorization"), headers: req.headers })
  if (decision.ok) {
    if (ADMIN_PAGES.test(pathname) && !roleAtLeast(decision.actor.role, "admin"))
      return new NextResponse("This page is for admins.", { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } })
    return NextResponse.next()
  }
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: decision.message }, { status: decision.status })
  const to = new URL("/login", req.url)
  if (pathname !== "/") to.searchParams.set("next", pathname + req.nextUrl.search)
  return NextResponse.redirect(to)
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"] }
