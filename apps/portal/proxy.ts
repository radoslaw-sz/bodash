import { NextResponse, type NextRequest } from "next/server"
import { authorize } from "@/lib/auth"

/**
 * The one gate in front of pages and /api (docs/DEPLOY.md). Pages need the
 * admin session; /api accepts the session or a bearer token with the scope
 * the request needs. Public: the login page, health, version, and the
 * sandbox assets (a frame on another origin has no session; it only gets the
 * block's compiled code, data goes through its MessagePort).
 */
const PUBLIC = /^\/(login|api\/(health|version)|sandbox\/)/

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  if (PUBLIC.test(pathname)) return NextResponse.next()
  const decision = await authorize({ method: req.method, pathname, cookie: req.cookies.get("bodash_session")?.value, authorization: req.headers.get("authorization"), headers: req.headers })
  if (decision.ok) return NextResponse.next()
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: decision.message }, { status: decision.status })
  const to = new URL("/login", req.url)
  if (pathname !== "/") to.searchParams.set("next", pathname + req.nextUrl.search)
  return NextResponse.redirect(to)
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"] }
