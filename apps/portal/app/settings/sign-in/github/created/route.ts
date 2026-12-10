import { readBlob } from "@bodash/core/server"
import { cookies } from "next/headers"
import { installUrl } from "@bodash/core/server"
import { currentActor } from "@/lib/actor"
import { getAuthConfig, recordAudit, roleAtLeast } from "@/lib/auth"
import { shell, esc } from "@/lib/auth-pages"
import { callbackUrl, getSignInStore, githubClient } from "@/lib/github"
import { MANIFEST_COOKIE } from "@/lib/github-manifest"
import { portalUrl } from "@/lib/gateway"
import { storeActor } from "@/lib/users"

export const dynamic = "force-dynamic"

const problem = (message: string, status = 400) => shell("GitHub App", `<main><h1>GitHub App</h1><p class="err" role="alert">${esc(message)}</p><p><a href="/settings/sign-in">Back to sign-in settings</a></p></main>`, status)

/** GitHub sends the admin here with a one-time code for the app it just made. */
export async function GET(req: Request) {
  const actor = await currentActor()
  if (!actor || !roleAtLeast(actor.role, "admin")) return problem("This needs the admin role.", 403)
  const config = getAuthConfig()
  const store = getSignInStore()
  if (!config.enabled || !store) return problem("Sign-in settings need Postgres and sign-in turned on.")
  const params = new URL(req.url).searchParams
  const jar = await cookies()
  const started = readBlob<{ state: string; host: string; userId: string | null }>(config.secret, "github-manifest", jar.get(MANIFEST_COOKIE)?.value)
  const code = params.get("code")
  if (!started || !code || params.get("state") !== started.state || started.userId !== actor.id) return problem("This link has expired or was not started here. Start again from the settings.")
  jar.delete({ name: MANIFEST_COOKIE, path: "/settings/sign-in" })
  try {
    const app = await githubClient(started.host).convertManifest(code)
    await store.saveApp(
      storeActor(actor),
      { host: started.host, appId: String(app.id), clientId: app.client_id, slug: app.slug, htmlUrl: app.html_url, callbackUrl: callbackUrl(portalUrl()) },
      { clientSecret: app.client_secret, privateKey: app.pem },
    )
    await recordAudit(actor.id, "signin.github.create", "github", { host: started.host, appId: app.id, slug: app.slug })
    return new Response(null, { status: 303, headers: { location: installUrl(started.host, app.slug), "referrer-policy": "no-referrer" } })
  } catch (e) {
    return problem((e as Error).message, 502)
  }
}
