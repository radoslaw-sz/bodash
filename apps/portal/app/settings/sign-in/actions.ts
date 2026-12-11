"use server"

import { revalidatePath } from "next/cache"
import { cookies, headers } from "next/headers"
import { githubAppManifest, isGitHubLogin, manifestPostUrl, normalizeGitHubHost, randomState, signBlob } from "@bodash/core/server"
import { UserError, type SignInRules, type TeamRole } from "@bodash/store-postgres"
import { requireRole } from "@/lib/actor"
import { getAuthConfig, recordAudit, type PortalActor } from "@/lib/auth"
import { getSignInStore, githubClient, githubSettings, installationToken } from "@/lib/github"
import { accessOf, joinRole } from "@/lib/github-access"
import { syncGitHub } from "@/lib/github-sync"
import { MANIFEST_COOKIE, MANIFEST_TTL_MS } from "@/lib/github-manifest"
import { portalUrl } from "@/lib/gateway"
import { storeActor } from "@/lib/users"

export interface SignInState {
  error?: string
  ok?: string
}

function store() {
  const s = getSignInStore()
  if (!s) throw new UserError("Sign-in settings need BoDash to run with Postgres.", "conflict")
  return s
}

const fail = (e: unknown): { error: string } => {
  // GitHub's answers and a bad address are for the admin to read; they hold no secret.
  if (e instanceof UserError || (e as Error).name === "GitHubError" || /GitHub address/.test((e as Error).message)) return { error: (e as Error).message }
  throw e
}

async function done(actor: PortalActor, action: string, data?: unknown) {
  await recordAudit(actor.id, action, "github", data)
  revalidatePath("/settings/sign-in")
}

/** The first step of the manifest flow: what the browser must POST to GitHub, and a cookie that ties the way back to this admin. */
export async function startGitHubApp(host: string, org: string): Promise<{ error: string } | { url: string; manifest: string }> {
  const actor = await requireRole("admin")
  try {
    store()
    const config = getAuthConfig()
    if (!config.enabled) return { error: "Turn sign-in on first (BODASH_AUTH)." }
    const origin = normalizeGitHubHost(host)
    const name = org.trim()
    if (!isGitHubLogin(name)) return { error: "Type the organisation's name as in its GitHub URL." }
    const state = randomState()
    const proto = (await headers()).get("x-forwarded-proto") ?? "http"
    ;(await cookies()).set(MANIFEST_COOKIE, signBlob(config.secret, "github-manifest", { state, host: origin, userId: actor.id }, MANIFEST_TTL_MS), {
      path: "/settings/sign-in",
      httpOnly: true,
      sameSite: "lax",
      maxAge: MANIFEST_TTL_MS / 1000,
      secure: proto === "https",
    })
    return { url: manifestPostUrl(origin, name, state), manifest: JSON.stringify(githubAppManifest({ bodashUrl: portalUrl(), org: name })) }
  } catch (e) {
    return fail(e)
  }
}

export async function saveGitHubRules(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const actor = await requireRole("admin")
  try {
    const teams: TeamRole[] = []
    for (const [key, value] of formData.entries()) {
      const m = key.match(/^team:([^:]+):(.+)$/)
      if (m && value && value !== "none") teams.push({ org: m[1]!, team: m[2]!, role: String(value) as TeamRole["role"] })
    }
    const rules: SignInRules = {
      mode: formData.get("mode") === "members" ? "members" : "invited",
      defaultRole: formData.get("defaultRole") === "editor" ? "editor" : "viewer",
      teams,
      pkce: formData.get("pkce") === "on",
    }
    await store().saveRules(storeActor(actor), rules)
    await done(actor, "signin.github.rules", { mode: rules.mode, defaultRole: rules.defaultRole, teams })
    return { ok: "Saved." }
  } catch (e) {
    return fail(e)
  }
}

export async function setGitHubDisabled(formData: FormData) {
  const actor = await requireRole("admin")
  const disabled = formData.get("disabled") === "1"
  await store().setDisabled(storeActor(actor), disabled)
  await done(actor, disabled ? "signin.github.disable" : "signin.github.enable")
}

export async function removeGitHubOrg(formData: FormData) {
  const actor = await requireRole("admin")
  const org = String(formData.get("org"))
  await store().removeOrg(storeActor(actor), org)
  await done(actor, "signin.github.org-removed", { org })
}

export async function removeGitHubApp(_prev: SignInState, _formData: FormData): Promise<SignInState> {
  const actor = await requireRole("admin")
  try {
    await store().remove(storeActor(actor))
    await done(actor, "signin.github.remove")
    return { ok: "Removed. Delete the app on GitHub too: BoDash cannot." }
  } catch (e) {
    return fail(e)
  }
}

/** The background check, now: after changing teams, or to see that GitHub answers. */
export async function checkMembershipsNow(_prev: SignInState, _formData: FormData): Promise<SignInState> {
  await requireRole("admin")
  try {
    const r = await syncGitHub()
    revalidatePath("/settings/sign-in")
    if (!r) return { error: "GitHub sign-in is off or not installed anywhere." }
    const summary = `${r.checked} checked, ${r.roles} role(s) changed, ${r.disabled} disabled, ${r.unlinked} unlinked.`
    return r.errors.length ? { error: `${summary} GitHub did not answer for everything, so nothing was taken away: ${r.errors.join("; ")}` } : { ok: summary }
  } catch (e) {
    return fail(e)
  }
}

/** What signing in with GitHub would give someone, without signing anyone in. */
export async function checkGitHubAccess(_prev: SignInState, formData: FormData): Promise<SignInState> {
  await requireRole("admin")
  try {
    const login = String(formData.get("login") ?? "").trim().replace(/^@/, "")
    if (!isGitHubLogin(login)) return { error: "Type a GitHub login." }
    const settings = await githubSettings()
    const org = settings?.orgs[0]
    if (!settings || !org) return { error: "Install the app in an organisation first." }
    const person = await githubClient(settings.host).userByLogin(await installationToken(settings, org), login)
    const access = await accessOf(settings, person)
    if (!access.orgs.length) return { error: access.errors.length ? `GitHub did not answer: ${access.errors.join("; ")}` : `@${login} is not a member of ${settings.orgs.map((o) => o.login).join(", ")}: they cannot sign in with GitHub.` }
    const { role } = joinRole(settings, access)
    const how = access.team ? `from the team ${access.team.ref}` : "the default"
    return {
      ok:
        settings.mode === "members"
          ? `@${login} can join as ${role} (${how}).`
          : `@${login} is a member of ${access.orgs.join(", ")}: they sign in with GitHub once invited or linked.${access.team ? ` Their team gives ${role}.` : ""}`,
    }
  } catch (e) {
    return fail(e)
  }
}
