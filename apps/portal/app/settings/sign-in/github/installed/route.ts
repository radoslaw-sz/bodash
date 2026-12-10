import { appJwt } from "@bodash/core/server"
import { currentActor } from "@/lib/actor"
import { recordAudit, roleAtLeast } from "@/lib/auth"
import { esc, shell } from "@/lib/auth-pages"
import { getSignInStore, githubClient, githubSettings } from "@/lib/github"
import { storeActor } from "@/lib/users"

export const dynamic = "force-dynamic"

const problem = (message: string, status = 400) => shell("GitHub App", `<main><h1>GitHub App</h1><p class="err" role="alert">${esc(message)}</p><p><a href="/settings/sign-in">Back to sign-in settings</a></p></main>`, status)
const back = () => new Response(null, { status: 303, headers: { location: "/settings/sign-in" } })

/**
 * GitHub's `setup_url`: the app was installed somewhere. The id in the URL is only a hint — it is asked about with the
 * app's own key, which answers for its own installations alone.
 */
export async function GET(req: Request) {
  const actor = await currentActor()
  if (!actor || !roleAtLeast(actor.role, "admin")) return problem("This needs the admin role.", 403)
  const store = getSignInStore()
  const settings = await githubSettings()
  const id = Number(new URL(req.url).searchParams.get("installation_id"))
  if (!store || !settings || !Number.isInteger(id) || id <= 0) return back()
  try {
    const found = await githubClient(settings.host).installation(appJwt(settings.appId, settings.privateKey), id)
    if (found.account.type && found.account.type !== "Organization") return problem("Install the app in an organisation, not in a personal account.")
    await store.addOrg(storeActor(actor), { login: found.account.login, installationId: found.id })
    await recordAudit(actor.id, "signin.github.installed", "github", { org: found.account.login })
    return back()
  } catch (e) {
    return problem((e as Error).message, 502)
  }
}
