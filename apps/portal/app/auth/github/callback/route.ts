import { DEFAULT_WORKSPACE_ID, getEntitlements, readBlob, readSession, SESSION_COOKIE, signBlob } from "@bodash/core/server"
import { clearMemberCache, clientKey, getAuthConfig, getBreakGlassMode, getLoginLimiter, getUserStore } from "@/lib/auth"
import { esc, safeNext, shell, signedIn } from "@/lib/auth-pages"
import { callbackUrl, githubClient, githubSettings } from "@/lib/github"
import { FLOW_COOKIE, FLOW_TTL_MS, flowCookie, SET_PASSWORD_COOKIE, type Flow } from "@/lib/github-flow"
import { linkToAccount, signInWithGitHub, type Person } from "@/lib/github-signin"
import { portalUrl } from "@/lib/gateway"

export const dynamic = "force-dynamic"

const page = (message: string, status: number, back = { href: "/login", label: "Back to sign in" }) => {
  const res = shell("Sign in with GitHub", `<main><h1>Sign in with GitHub</h1><p class="err" role="alert">${esc(message)}</p><p><a href="${back.href}">${back.label}</a></p></main>`, status)
  res.headers.append("set-cookie", flowCookie("", false, 0))
  return res
}

/** GitHub sends the person back here. Their token is used once, to learn who they are, and thrown away. */
export async function GET(req: Request) {
  const config = getAuthConfig()
  const users = getUserStore()
  if (!config.enabled || !users) return page("Signing in with GitHub needs BoDash to run with Postgres and sign-in turned on.", 400)
  const params = new URL(req.url).searchParams
  const cookie = req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${FLOW_COOKIE}=([^;]+)`))?.[1]
  const flow = readBlob<Flow>(config.secret, "github-oauth", cookie)
  if (!flow || params.get("state") !== flow.state) return page("This sign-in has expired or did not start in this browser. Try again.", 400)
  const code = params.get("code")
  if (!code) return page("GitHub sign-in was cancelled.", 400)

  const limiter = getLoginLimiter()
  const key = `github|${clientKey(req.headers)}`
  const wait = await limiter.retryAfter(key)
  if (wait > 0) return page(`Too many attempts. Try again in ${Math.ceil(wait / 60)} min.`, 429)

  try {
    const settings = await githubSettings()
    if (!settings || settings.disabled || !settings.orgs.length) return page("Signing in with GitHub is turned off here.", 403)
    const api = githubClient(settings.host)
    const token = await api.exchangeCode({ clientId: settings.clientId, clientSecret: settings.clientSecret, code, redirectUri: callbackUrl(portalUrl()), verifier: flow.verifier })
    const [user, emails] = await Promise.all([api.user(token), api.emails(token).catch(() => [])])
    const person: Person = { id: user.id, login: user.login, name: user.name, email: emails.find((e) => e.primary && e.verified)?.email }

    const rules = { maxEditors: getEntitlements(DEFAULT_WORKSPACE_ID).maxEditors, requireOwner: getBreakGlassMode() === "off" }
    if (flow.purpose !== "login") {
      const account = { href: "/account", label: "Back to your account" }
      // The same person, still signed in: the round trip must not hand one account's GitHub to another.
      const session = readSession(config.secret, req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`))?.[1])
      const member = session && session.u === flow.userId ? await users.get(session.u) : null
      if (!member || member.disabled || String(member.sessionVersion) !== session!.v) return page("Sign in again, then retry.", 403)
      const headers = new Headers({ location: "/account", "cache-control": "no-store" })
      headers.append("set-cookie", flowCookie("", false, 0))
      if (flow.purpose === "link") {
        const linked = await linkToAccount({ users, settings, rules }, person, member)
        if (!linked.ok) return page(linked.message, 403, account)
        clearMemberCache(member.id)
      } else {
        if ((await users.byIdentity(settings.provider, String(person.id)))?.id !== member.id) return page(`@${person.login} is not the GitHub account linked to you.`, 403, account)
        const secure = new URL(portalUrl()).protocol === "https:" ? "; Secure" : ""
        headers.append("set-cookie", `${SET_PASSWORD_COOKIE}=${signBlob(config.secret, "set-password", { userId: member.id }, FLOW_TTL_MS)}; Path=/account; HttpOnly; SameSite=Lax; Max-Age=${FLOW_TTL_MS / 1000}${secure}`)
      }
      await limiter.succeed(key)
      return new Response(null, { status: 303, headers })
    }
    const result = await signInWithGitHub({ users, settings, rules }, person, flow.invite)
    if (!result.ok) {
      await limiter.fail(key)
      console.warn(`[bodash] GitHub sign-in refused for @${person.login}: ${result.message}`)
      return page(result.message, 403)
    }
    await limiter.succeed(key)
    clearMemberCache(result.member.id)
    const done = signedIn(req, config.secret, safeNext(flow.next), { u: result.member.id, v: String(result.member.sessionVersion) })
    done.headers.append("set-cookie", flowCookie("", false, 0))
    return done
  } catch (e) {
    console.warn(`[bodash] GitHub sign-in failed: ${(e as Error).message}`)
    return page((e as Error).name === "GitHubError" || (e as Error).name === "UserError" ? (e as Error).message : "Signing in with GitHub failed. Try again, or use a password.", 502)
  }
}
