"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { DEMO_SCAN_RESULT } from "@bodash/core"
import type { RepoScope } from "@bodash/core"
import type { DashboardItem } from "@bodash/core"
import { instantiateTemplate, pinView as pin, saveDashboardLayout as saveLayout, setViewScope as saveViewScope, store, submitScan, unpinView as unpin } from "@/lib/gateway"
import { connectors } from "@/lib/plugins"

export async function saveCredentials(formData: FormData) {
  const connector = connectors.require(String(formData.get("connectorId")))
  const credentials: Record<string, string> = {}
  for (const f of connector.manifest.credentials) {
    const v = String(formData.get(f.key) ?? "").trim()
    if (v) credentials[f.key] = v
  }
  await store.setCredentials(connector.manifest.id, credentials)
  revalidatePath("/", "layout")
}

/** Leave the first-run screen without scanning; repositories can be added later from Repositories. */
export async function skipOnboarding() {
  await store.setOnboardingSkipped(true)
  revalidatePath("/", "layout")
  redirect("/")
}

export async function loadDemoScan() {
  const result = await submitScan({ ...DEMO_SCAN_RESULT, scannedAt: new Date().toISOString() })
  if (!result.ok) throw new Error(result.errors.join("\n"))
  // No revalidate: the first-run screen picks the scan up itself and transitions to the Overview.
}

export async function deleteScan(formData: FormData) {
  const repoId = String(formData.get("repoId"))
  await Promise.all([store.deleteScan(repoId), store.deleteProgress(repoId)])
  revalidatePath("/", "layout")
}

/** Form → repository scope: `repos=*` or one `repos` field per checked repository; nothing checked = all. */
function scopeFrom(formData: FormData): RepoScope | undefined {
  const picked = formData.getAll("repos").map(String).filter(Boolean)
  return !picked.length || picked.includes("*") ? undefined : picked
}

/** Adds a template to the dashboard with the chosen repositories. `open` jumps to the new view. */
export async function addTemplateView(formData: FormData) {
  const view = await instantiateTemplate(String(formData.get("templateId")), scopeFrom(formData))
  revalidatePath("/", "layout")
  // Otherwise stay on the current page — adding only puts the view on the dashboard.
  if (formData.get("open")) redirect(`/views/${view.id}`)
}

/** Default repositories of a saved view (widgets with their own source.repos keep theirs). */
export async function setViewScope(formData: FormData) {
  const viewId = String(formData.get("viewId"))
  const result = await saveViewScope(viewId, scopeFrom(formData))
  if ("errors" in result) throw new Error(result.errors.join("\n"))
  revalidatePath("/", "layout")
  redirect(`/views/${viewId}`)
}

// ---- dismissed suggestions --------------------------------------------------------

export async function setDismissed(formData: FormData) {
  const kind = formData.get("kind")
  if (kind !== "integrations" && kind !== "views") throw new Error("Unknown kind")
  await store.setDismissed(kind, String(formData.get("id")), formData.get("dismissed") === "1")
  revalidatePath("/", "layout")
}

/** Removes a saved view (and its card); stays on the current page unless `redirectTo` is set (e.g. when on the view itself). */
export async function deleteView(formData: FormData) {
  await store.deleteView(String(formData.get("viewId")))
  revalidatePath("/", "layout")
  const to = formData.get("redirectTo")
  if (typeof to === "string" && to.startsWith("/")) redirect(to)
}

// ---- main dashboard (cards) -------------------------------------------------------

/** Puts a view's card on the dashboard. */
export async function pinView(formData: FormData) {
  const result = await pin(String(formData.get("viewId")))
  if ("errors" in result) throw new Error(result.errors.join("\n"))
  revalidatePath("/", "layout")
}

/** Takes a view's card off the dashboard; the view stays. */
export async function unpinView(formData: FormData) {
  await unpin(String(formData.get("viewId")))
  revalidatePath("/", "layout")
}

/** Positions after drag / resize. No revalidate — the grid already shows the new layout. */
export async function saveDashboardLayout(items: DashboardItem[]) {
  const result = await saveLayout({ items })
  if ("errors" in result) throw new Error(result.errors.join("\n"))
}
