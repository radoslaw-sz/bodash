import { safeEqual, SESSION_COOKIE, SESSION_TTL_MS, signSession } from "@bodash/core/server"
import { clientKey, consumeLoginTicket, getAuthConfig, getLoginLimiter } from "@/lib/auth"

export const dynamic = "force-dynamic"

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** Only a path on this site ("/x", never "//host" or a scheme). */
const safeNext = (n: string | null | undefined) => (n && /^\/(?![/\\])/.test(n) ? n : "/")

const page = (next: string, error?: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in · BoDash</title>
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}form{width:min(22rem,90vw);display:grid;gap:.75rem}
h1{font-size:1.25rem;margin:0}input,button{font:inherit;padding:.6rem .75rem;border-radius:.5rem;border:1px solid #8884}button{cursor:pointer;background:#2563eb;color:#fff;border-color:#2563eb}p{margin:0;color:#c2410c}</style></head>
<body><form method="post" action="/login"><h1>BoDash</h1>${error ? `<p role="alert">${esc(error)}</p>` : ""}
<input type="hidden" name="next" value="${esc(next)}"><input type="password" name="password" placeholder="Admin password" autocomplete="current-password" autofocus required><button>Sign in</button></form></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY" } },
  )

/** The session cookie a successful sign-in sets (`Secure` on https). */
function signedIn(req: Request, secret: string, next: string) {
  const secure = (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "")) === "https"
  const cookie = `${SESSION_COOKIE}=${signSession(secret)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure ? "; Secure" : ""}`
  return new Response(null, { status: 303, headers: { location: next, "set-cookie": cookie, "cache-control": "no-store", "referrer-policy": "no-referrer" } })
}

export async function GET(req: Request) {
  const config = getAuthConfig()
  if (!config.enabled) return new Response(null, { status: 303, headers: { location: "/" } })
  const params = new URL(req.url).searchParams
  const next = safeNext(params.get("next"))
  const ticket = params.get("ticket")
  if (ticket === null) return page(next)
  // A one-time link from `bodash init` / `bodash open`: the redirect drops it from the address bar.
  const limiter = getLoginLimiter()
  const key = clientKey(req.headers)
  const wait = await limiter.retryAfter(key)
  if (wait > 0) return page(next, `Too many attempts. Try again in ${Math.ceil(wait / 60)} min.`, 429)
  if (!consumeLoginTicket(ticket)) {
    await limiter.fail(key)
    return page(next, "This sign-in link has expired or was already used. Sign in with the password, or run `bodash open` for a new link.", 401)
  }
  await limiter.succeed(key)
  return signedIn(req, config.secret, next)
}

export async function POST(req: Request) {
  const config = getAuthConfig()
  if (!config.enabled) return new Response(null, { status: 303, headers: { location: "/" } })
  const form = await req.formData().catch(() => null)
  const next = safeNext(String(form?.get("next") ?? ""))
  const limiter = getLoginLimiter()
  const key = clientKey(req.headers)
  const wait = await limiter.retryAfter(key)
  if (wait > 0) return page(next, `Too many attempts. Try again in ${Math.ceil(wait / 60)} min.`, 429)
  if (!safeEqual(String(form?.get("password") ?? ""), config.password)) {
    await limiter.fail(key)
    console.warn(`[bodash] failed login from ${key}`)
    return page(next, "Wrong password.", 401)
  }
  await limiter.succeed(key)
  return signedIn(req, config.secret, next)
}
