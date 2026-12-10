import { DEFAULT_WORKSPACE_ID, getEntitlements, readBlob } from "@bodash/core/server"
import { clearMemberCache, clientKey, getAuthConfig, getBreakGlassMode, getLoginLimiter, getUserStore } from "@/lib/auth"
import { esc, safeNext, shell, signedIn } from "@/lib/auth-pages"
import { callbackUrl, githubClient, githubSettings } from "@/lib/github"
import { FLOW_COOKIE, flowCookie, type Flow } from "@/lib/github-flow"
import { signInWithGitHub, type Person } from "@/lib/github-signin"
import { portalUrl } from "@/lib/gateway"

export const dynamic = "force-dynamic"

const page = (message: string, status: number) => {
  const res = shell("Sign in with GitHub", `<main><h1>BoDash</h1><p class="err" role="alert">${esc(message)}</p><p><a href="/login">Back to sign in</a></p></main>`, status)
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
