import { DEFAULT_WORKSPACE_ID, getEntitlements, hashPassword, looksLikeInvite, nameProblem, passwordProblem } from "@bodash/core/server"
import { UserError } from "@bodash/store-postgres"
import { clearMemberCache, clientKey, getAuthConfig, getLoginLimiter, getUserStore } from "@/lib/auth"
import { esc, safeNext, shell, signedIn } from "@/lib/auth-pages"
import { sameOrigin } from "@/lib/cli-authorize"
import { backWith } from "@/lib/flash"

/**
 * What the invitation page (../page.tsx) posts to. Public (the person has no account yet), so it asks for nothing but
 * what the link holds and limits attempts per client.
 */
export const dynamic = "force-dynamic"

type Ctx = { params: Promise<{ token: string }> }

const problemPage = (message: string) => shell("Invitation", `<main><h1>Invitation</h1><p class="err" role="alert">${esc(message)}</p></main>`, 403)

export async function POST(req: Request, ctx: Ctx) {
  const { token } = await ctx.params
  const config = getAuthConfig()
  const users = getUserStore()
  const path = `/invite/${encodeURIComponent(token)}`
  // The page itself says when the link is gone, or why this cannot work here.
  const toPage = () => new Response(null, { status: 303, headers: { location: path } })
  if (!config.enabled || !users) return toPage()
  const origin = req.headers.get("origin")
  if (origin && !sameOrigin(origin, req.url, req.headers.get("x-forwarded-host"), req.headers.get("x-forwarded-proto"))) return problemPage("This request did not come from BoDash itself.")
  const limiter = getLoginLimiter()
  const key = `invite|${clientKey(req.headers)}`
  const wait = await limiter.retryAfter(key)
  if (wait > 0) return backWith(path, { error: `Too many attempts. Try again in ${Math.ceil(wait / 60)} min.` })
  const invite = looksLikeInvite(token) ? await users.invites.peek(token) : null
  if (!invite) {
    await limiter.fail(key)
    return toPage()
  }
  const data = await req.formData().catch(() => null)
  const password = String(data?.get("password") ?? "")
  const problem = passwordProblem(password)
  const name = String(data?.get("name") ?? "").trim()
  // An address the admin typed into the invitation is vouched for (they know the person); one the person types is not.
  const email = invite.email ?? String(data?.get("email") ?? "").trim()
  if (problem) return backWith(path, { error: problem, name, email })

  if (invite.kind === "reset") {
    const used = await users.invites.consume(token)
    const target = used?.userId ? await users.get(used.userId) : null
    if (!used || !target || target.disabled) return toPage()
    const version = await users.setPassword(target.id, await hashPassword(password))
    clearMemberCache(target.id)
    await users.audit.record({ actorId: target.id, action: "user.password-reset", target: target.id })
    return signedIn(req, config.secret, "/", { u: target.id, v: String(version) })
  }

  const nameError = nameProblem(name)
  if (nameError) return backWith(path, { error: nameError, name, email })
  if (await users.byEmail(email)) return backWith(path, { error: "Someone with this email already has an account. Sign in, or ask an admin to reset your password.", name, email })
  const used = await users.invites.consume(token)
  if (!used) return toPage()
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
    if (e instanceof UserError) return backWith(path, { error: e.message, name, email })
    throw e
  }
}
