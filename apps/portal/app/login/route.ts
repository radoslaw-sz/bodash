import { BREAK_GLASS_ID, breakGlassVersion, hashPassword, hashToken, passwordNeedsRehash, safeEqual, verifyPassword } from "@bodash/core/server"
import { clientKey, consumeLoginTicket, getAuthConfig, getBreakGlassMode, getLoginLimiter, getUserStore } from "@/lib/auth"
import { esc, safeNext, shell, signedIn } from "@/lib/auth-pages"
import { sameOrigin } from "@/lib/cli-authorize"
import { githubSignInAvailable } from "@/lib/github"

export const dynamic = "force-dynamic"

const WRONG = "Wrong email or password."

async function hasAccounts(): Promise<boolean> {
  const users = getUserStore()
  return !!users && (await users.list()).length > 0
}

/** `instance` = show only the instance password (a link on the accounts form). */
async function page(next: string, opts: { error?: string; status?: number; instance?: boolean; email?: string } = {}) {
  const accounts = (await hasAccounts()) && !opts.instance
  const instanceOk = getBreakGlassMode() === "form"
  const hidden = `<input type="hidden" name="next" value="${esc(next)}">`
  const err = opts.error ? `<p class="err" role="alert">${esc(opts.error)}</p>` : ""
  // GitHub first when it is set up; the password forms stay below it.
  const github = !opts.instance && (await githubSignInAvailable()) ? `<a class="btn" href="/auth/github?next=${encodeURIComponent(next)}">Sign in with GitHub</a><p class="or">or</p>` : ""
  const form = accounts
    ? `<form method="post" action="/login"><h1>BoDash</h1>${err}${github}${hidden}
<label>Email<input type="email" name="email" value="${esc(opts.email ?? "")}" autocomplete="username" autofocus required></label>
<label>Password<input type="password" name="password" autocomplete="current-password" required></label><button>Sign in</button>
${instanceOk ? `<p class="muted"><a href="/login?instance=1&next=${encodeURIComponent(next)}">Use the instance password</a></p>` : ""}</form>`
    : instanceOk || opts.instance
      ? `<form method="post" action="/login"><h1>BoDash</h1>${err}${github}${hidden}<input type="password" name="password" placeholder="${(await hasAccounts()) || opts.instance ? "Instance password" : "Admin password"}" autocomplete="current-password" autofocus required><button>Sign in</button>
${(await hasAccounts()) ? `<p class="muted"><a href="/login?next=${encodeURIComponent(next)}">Sign in with an account</a></p>` : ""}</form>`
      : `<main><h1>BoDash</h1>${err}${github.replace('<p class="or">or</p>', "")}<p>Sign in is by account only here. Ask an admin for an invitation, or run <code>bodash open</code> on the machine that runs BoDash.</p></main>`
  return shell("Sign in", form, opts.status ?? 200)
}

export async function GET(req: Request) {
  const config = getAuthConfig()
  if (!config.enabled) return new Response(null, { status: 303, headers: { location: "/" } })
  const params = new URL(req.url).searchParams
  const next = safeNext(params.get("next"))
  const ticket = params.get("ticket")
  if (ticket === null) return page(next, { instance: params.get("instance") === "1" })
  // A one-time link from `bodash new` / `bodash open`: the redirect drops it from the address bar.
  const limiter = getLoginLimiter()
  const key = clientKey(req.headers)
  const wait = await limiter.retryAfter(key)
  if (wait > 0) return page(next, { error: `Too many attempts. Try again in ${Math.ceil(wait / 60)} min.`, status: 429 })
  if (getBreakGlassMode() === "off") return page(next, { error: "Sign-in links are turned off here (BODASH_BREAK_GLASS=off).", status: 403 })
  if (!consumeLoginTicket(ticket)) {
    await limiter.fail(key)
    return page(next, { error: "This sign-in link has expired or was already used. Sign in with the password, or run `bodash open` for a new link.", status: 401 })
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
    if (wait > 0) return page(next, { error: `Too many attempts. Try again in ${Math.ceil(wait / 60)} min.`, status: 429, email })
  }
  const failed = async (message: string) => {
    for (const k of keys) await limiter.fail(k)
    console.warn(`[bodash] failed login from ${ip}`)
    return page(next, { error: message, status: 401, email, instance: !email })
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

  if (getBreakGlassMode() !== "form") return page(next, { error: "Signing in with the instance password is turned off here. Use your account.", status: 403 })
  if (!safeEqual(password, config.password)) return failed("Wrong password.")
  await succeeded()
  return signedIn(req, config.secret, next, { u: BREAK_GLASS_ID, v: breakGlassVersion(config.secret, config.password) })
}
