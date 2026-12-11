import { SESSION_COOKIE } from "@bodash/core/server"

export const dynamic = "force-dynamic"

/** Needs no role. Another site must not be able to sign people out, hence the check. */
export async function POST(req: Request) {
  if (req.headers.get("sec-fetch-site") === "cross-site") return new Response("Cross-site request", { status: 403 })
  return new Response(null, { status: 303, headers: { location: "/login", "set-cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` } })
}
