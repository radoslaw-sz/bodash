import { DEFAULT_WORKSPACE_ID, getEntitlements, hashPassword, looksLikeInvite, nameProblem, passwordProblem } from "@bodash/core/server"
import { UserError } from "@bodash/store-postgres"
import { clearMemberCache, clientKey, getAuthConfig, getLoginLimiter, getUserStore } from "@/lib/auth"
import { esc, safeNext, shell, signedIn } from "@/lib/auth-pages"
import { sameOrigin } from "@/lib/cli-authorize"
import { githubSignInAvailable } from "@/lib/github"

/**
 * An invitation to join, or a password reset (docs/USERS.md): a one-time link an admin copies to the person. Public
 * (the person has no account yet), so it asks for nothing but what the link holds and limits attempts per client.
 */
export const dynamic = "force-dynamic"

type Ctx = { params: Promise<{ token: string }> }

const gone = (message = "This link has expired or was already used. Ask an admin for a new one.") => shell("Invitation", `<main><h1>BoDash</h1><p class="err" role="alert">${esc(message)}</p></main>`, 410)

export async function GET(_req: Request, ctx: Ctx) {
  const { token } = await ctx.params
  const users = getUserStore()
  if (!getAuthConfig().enabled || !users) return gone("Accounts need BoDash to run with Postgres and sign-in turned on.")
  const invite = looksLikeInvite(token) ? await users.invites.peek(token) : null
  if (!invite) return gone()
  return form(token, invite, "", {}, 200, await githubSignInAvailable())
}

function form(token: string, invite: { kind: "invite" | "reset"; role: string | null; email: string | null }, error: string, values: { name?: string; email?: string } = {}, status = 200, github = false) {
  const err = error ? `<p class="err" role="alert">${esc(error)}</p>` : ""
  const pw = `<label>Password<input type="password" name="password" autocomplete="new-password" minlength="10" required></label>`
  const body =
    invite.kind === "reset"
      ? `<form method="post" action="/invite/${esc(token)}"><h1>New password</h1>${err}<p class="muted">${esc(invite.email ?? "")}</p>${pw}<button>Set password and sign in</button></form>`
      : `<form method="post" action="/invite/${esc(token)}"><h1>Join BoDash</h1>${err}<p class="muted">You are invited as ${esc(invite.role ?? "viewer")}.</p>
${github ? `<a class="btn" href="/auth/github?invite=${encodeURIComponent(token)}">Join with GitHub</a><p class="or">or choose a password</p>` : ""}
<label>Your name<input name="name" value="${esc(values.name ?? "")}" autocomplete="name" maxlength="80" autofocus required></label>
<label>Email<input type="email" name="email" value="${esc(invite.email ?? values.email ?? "")}" autocomplete="username" ${invite.email ? "readonly" : ""} required></label>${pw}<button>Create account</button></form>`
  return shell("Invitation", body, status)
}

export async function POST(req: Request, ctx: Ctx) {
  const { token } = await ctx.params
  const config = getAuthConfig()
  const users = getUserStore()
  if (!config.enabled || !users) return gone("Accounts need BoDash to run with Postgres and sign-in turned on.")
  const origin = req.headers.get("origin")
  if (origin && !sameOrigin(origin, req.url, req.headers.get("x-forwarded-host"), req.headers.get("x-forwarded-proto"))) return gone("This request did not come from BoDash itself.")
  const limiter = getLoginLimiter()
  const key = `invite|${clientKey(req.headers)}`
  const wait = await limiter.retryAfter(key)
  if (wait > 0) return gone(`Too many attempts. Try again in ${Math.ceil(wait / 60)} min.`)
  const invite = looksLikeInvite(token) ? await users.invites.peek(token) : null
  if (!invite) {
    await limiter.fail(key)
    return gone()
  }
  const data = await req.formData().catch(() => null)
  const password = String(data?.get("password") ?? "")
  const problem = passwordProblem(password)
  const name = String(data?.get("name") ?? "").trim()
  // An address the admin typed into the invitation is vouched for (they know the person); one the person types is not.
  const email = invite.email ?? String(data?.get("email") ?? "").trim()
  if (problem) return form(token, invite, problem, { name, email }, 400)

  if (invite.kind === "reset") {
    const used = await users.invites.consume(token)
    const target = used?.userId ? await users.get(used.userId) : null
    if (!used || !target || target.disabled) return gone()
    const version = await users.setPassword(target.id, await hashPassword(password))
    clearMemberCache(target.id)
    await users.audit.record({ actorId: target.id, action: "user.password-reset", target: target.id })
    return signedIn(req, config.secret, "/", { u: target.id, v: String(version) })
  }

  const nameError = nameProblem(name)
  if (nameError) return form(token, invite, nameError, { name, email }, 400)
  if (await users.byEmail(email)) return form(token, invite, "Someone with this email already has an account. Sign in, or ask an admin to reset your password.", { name, email }, 409)
  const used = await users.invites.consume(token)
  if (!used) return gone()
  try {
    // The role comes from the invitation, never the form. A limit of seats makes the newcomer a viewer rather than failing.
    const { member, downgraded } = await users.create(
      { email, name, passwordHash: await hashPassword(password), role: used.role ?? "viewer", emailVerified: !!invite.email, joinedVia: "invite" },
      { maxEditors: getEntitlements(DEFAULT_WORKSPACE_ID).maxEditors },
    )
    await users.audit.record({ actorId: member.id, action: "user.join", target: member.id, data: { role: member.role, invitedRole: used.role, by: used.createdBy, downgraded } })
    const done = signedIn(req, config.secret, safeNext("/"), { u: member.id, v: String(member.sessionVersion) })
    if (!downgraded) return done
    const welcome = shell("Welcome", `<main><h1>Welcome, ${esc(member.name)}</h1><p>You joined as a <strong>viewer</strong>: no editor seat was left for the ${esc(used.role ?? "")} role you were invited with. Ask an admin to free one.</p><p><a href="/">Continue</a></p></main>`)
    welcome.headers.set("set-cookie", done.headers.get("set-cookie")!)
    return welcome
  } catch (e) {
    if (e instanceof UserError) return form(token, invite, e.message, { name, email }, 409)
    throw e
  }
}
