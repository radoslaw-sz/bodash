import { BREAK_GLASS_ID, breakGlassVersion, hashPassword, hashToken, passwordNeedsRehash, safeEqual, verifyPassword } from "@bodash/core/server"
import { clientKey, consumeLoginTicket, getAuthConfig, getBreakGlassMode, getLoginLimiter, getUserStore } from "@/lib/auth"
import { safeNext, shell, signedIn } from "@/lib/auth-pages"
import { sameOrigin } from "@/lib/cli-authorize"
import { backWith } from "@/lib/flash"

export const dynamic = "force-dynamic"

const WRONG = "Wrong email or password."

/** Back to the form with a message. `instance` = the instance password form. */
const back = (next: string, error: string, opts: { instance?: boolean; email?: string } = {}) =>
  backWith("/login", { error, email: opts.email }, `?${new URLSearchParams({ ...(opts.instance && { instance: "1" }), next })}`)

/**
 * What the sign-in page (../page.tsx) posts to, and where `proxy.ts` sends `/login?ticket=`.
 */
export async function GET(req: Request) {
  const config = getAuthConfig()
  if (!config.enabled) return new Response(null, { status: 303, headers: { location: "/" } })
  const params = new URL(req.url).searchParams
  const next = safeNext(params.get("next"))
  const ticket = params.get("ticket")
  if (ticket === null) return new Response(null, { status: 303, headers: { location: "/login" } })
  // A one-time link from `bodash new` / `bodash open`: the redirect drops it from the address bar.
  const limiter = getLoginLimiter()
  const key = clientKey(req.headers)
  const wait = await limiter.retryAfter(key)
  if (wait > 0) return back(next, `Too many attempts. Try again in ${Math.ceil(wait / 60)} min.`)
  if (getBreakGlassMode() === "off") return back(next, "Sign-in links are turned off here (BODASH_BREAK_GLASS=off).")
  if (!consumeLoginTicket(ticket)) {
    await limiter.fail(key)
    return back(next, "This sign-in link has expired or was already used. Sign in with the password, or run `bodash open` for a new link.")
  }
  await limiter.succeed(key)
  return signedIn(req, config.secret, next, { u: BREAK_GLASS_ID, v: breakGlassVersion(config.secret, config.password) })
}

let dummy: Promise<string> | undefined

export async function POST(req: Request) {
  const config = getAuthConfig()
  if (!config.enabled) return new Response(null, { status: 303, headers: { location: "/" } })
  // SameSite=Lax already keeps the cookie off another site's POST; a login form has no cookie to protect, so the Origin check is about login CSRF.
  const origin = req.headers.get("origin")
  if (origin && !sameOrigin(origin, req.url, req.headers.get("x-forwarded-host"), req.headers.get("x-forwarded-proto"))) return shell("Sign in", `<main><p class="err">This request did not come from BoDash itself.</p></main>`, 403)
  const form = await req.formData().catch(() => null)
  const next = safeNext(String(form?.get("next") ?? ""))
  const email = String(form?.get("email") ?? "").trim()
  const password = String(form?.get("password") ?? "")
  const limiter = getLoginLimiter()
  const ip = clientKey(req.headers)
  const keys = email ? [ip, `${ip}|${email.toLowerCase()}`] : [ip]
  for (const k of keys) {
    const wait = await limiter.retryAfter(k)
    if (wait > 0) return back(next, `Too many attempts. Try again in ${Math.ceil(wait / 60)} min.`, { email, instance: !email })
  }
  const failed = async (message: string) => {
    for (const k of keys) await limiter.fail(k)
    console.warn(`[bodash] failed login from ${ip}`)
    return back(next, message, { email, instance: !email })
  }
  const succeeded = async () => {
    for (const k of keys) await limiter.succeed(k)
  }

  if (email) {
    const users = getUserStore()
    const member = users ? await users.byEmail(email) : null
    const stored = member ? await users!.passwordHashOf(member.id) : null
    // Always one hash, so an unknown address takes as long as a wrong password.
    const ok = await verifyPassword(password, stored ?? (await (dummy ??= hashPassword(hashToken("dummy")))))
    if (!member || !stored || !ok || member.disabled) return failed(WRONG)
    await succeeded()
    if (passwordNeedsRehash(stored)) await users!.setPasswordKeepingSessions(member.id, await hashPassword(password)).catch(() => {})
    return signedIn(req, config.secret, next, { u: member.id, v: String(member.sessionVersion) })
  }

  if (getBreakGlassMode() !== "form") return back(next, "Signing in with the instance password is turned off here. Use your account.")
  if (!safeEqual(password, config.password)) return failed("Wrong password.")
  await succeeded()
  return signedIn(req, config.secret, next, { u: BREAK_GLASS_ID, v: breakGlassVersion(config.secret, config.password) })
}
