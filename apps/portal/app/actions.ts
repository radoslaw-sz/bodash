"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { DEMO_SCAN_RESULT } from "@bodash/core"
import type { Scope } from "@bodash/core"
import type { DashboardItem } from "@bodash/core"
import { DemoReadOnlyError, isDemo } from "@/lib/demo"
import { getDashboard, instantiateTemplate, removeConnection, removeView, invalidateView, nativeDimensionChoice, pickRepoConnection, saveAccount, pinCard as pin, saveDashboardLayout as saveLayout, setViewScope as saveViewScope, store, submitScan, unpinCard as unpin } from "@/lib/gateway"

/** A mutating action on the public demo. The store refuses the write either way. */
function denyDemo(): void {
  if (isDemo()) throw new DemoReadOnlyError()
}
import { requireRole } from "@/lib/actor"
import { recordAudit } from "@/lib/auth"
import { connectors } from "@/lib/plugins"

/**
 * Save a connection from a Portal form (secrets never pass through the AI):
 * update `connectionId`, add another account (`name` without `connectionId`)
 * or connect the integration (neither) — see `saveAccount`.
 */
export async function saveCredentials(formData: FormData) {
  const actor = await requireRole("admin")
  denyDemo()
  const connector = connectors.require(String(formData.get("connectorId")))
  const fields = Object.fromEntries(connector.manifest.credentials.map((f) => [f.key, String(formData.get(f.key) ?? "")]))
  await saveAccount({
    connectorId: connector.manifest.id,
    connectionId: String(formData.get("connectionId") ?? "") || undefined,
    name: String(formData.get("name") ?? "") || undefined,
    fields,
  })
  // Which connection and which keys changed, never the values.
  await recordAudit(actor.id, "connection.save", connector.manifest.id, { connectionId: String(formData.get("connectionId") ?? "") || null, fields: Object.keys(fields).filter((k) => fields[k]) })
  revalidatePath("/", "layout")
}

/** Fetch a view's data again now instead of waiting for its sources' TTL. */
export async function refreshView(viewId: string) {
  await requireRole("viewer")
  invalidateView(viewId)
  revalidatePath("/", "layout")
}

/** Remove a connection; repositories that used it fall back to the connector's remaining one. */
export async function deleteConnection(connectionId: string) {
  const actor = await requireRole("admin")
  denyDemo()
  await removeConnection(connectionId)
  await recordAudit(actor.id, "connection.delete", connectionId)
  revalidatePath("/", "layout")
}

/** Which connection reads a repository for one connector (`""` = back to the primary one). */
export async function setRepoConnection(repoId: string, connectorId: string, connectionId: string) {
  await requireRole("admin")
  denyDemo()
  await pickRepoConnection(repoId, connectorId, connectionId || undefined)
  revalidatePath("/", "layout")
}

/** Leave the first-run screen without scanning; repositories can be added later from Repositories. */
export async function skipOnboarding() {
  await requireRole("editor")
  denyDemo()
  await store.state.setOnboardingSkipped(true)
  revalidatePath("/", "layout")
  redirect("/")
}

export async function loadDemoScan() {
  const actor = await requireRole("editor")
  denyDemo()
  const result = await submitScan({ ...DEMO_SCAN_RESULT, scannedAt: new Date().toISOString() })
  if (!result.ok) throw new Error(result.errors.join("\n"))
  await recordAudit(actor.id, "scan.submit", DEMO_SCAN_RESULT.repo.id, { demo: true })
  // No revalidate: the first-run screen picks the scan up itself and transitions to the Overview.
}

export async function deleteScan(formData: FormData) {
  const actor = await requireRole("editor")
  denyDemo()
  const repoId = String(formData.get("repoId"))
  const [deleted] = await Promise.all([store.scans.delete(repoId), store.progress.delete(repoId)])
  if (deleted) await recordAudit(actor.id, "scan.delete", repoId)
  revalidatePath("/", "layout")
}

export interface AddedView {
  viewId: string
  title: string
  /** false when the template was already added with this scope — then there is nothing to undo. */
  created: boolean
  /** How many of its cards are on the dashboard now. */
  pinnedCards: number
}

/**
 * Adds a template (everything unless `scope` narrows it) and pins the chosen
 * cards (`cards` omitted = its main card). The caller shows the toast and navigates.
 */
export async function addTemplateView(templateId: string, opts: { scope?: Scope; cards?: string[] } = {}): Promise<AddedView> {
  const actor = await requireRole("editor")
  denyDemo()
  const { view, created } = await instantiateTemplate(templateId, opts.scope, { cards: opts.cards }, actor.id ?? undefined)
  if (created) await recordAudit(actor.id, "view.create", view.id, { template: templateId })
  const { items } = await getDashboard()
  revalidatePath("/", "layout")
  return { viewId: view.id, title: view.title, created, pinnedCards: items.filter((i) => i.viewId === view.id).length }
}

/** Undo of "Add to dashboard": removes the view and its card. */
export async function undoAddView(viewId: string) {
  const actor = await requireRole("editor")
  denyDemo()
  await removeView(viewId)
  await recordAudit(actor.id, "view.delete", viewId)
  revalidatePath("/", "layout")
}

/** Default scope of a saved view, per dimension ('*' or [] = everything); widgets that set a dimension themselves keep theirs. */
export async function setViewScope(viewId: string, patch: Scope) {
  const actor = await requireRole("editor")
  denyDemo()
  const result = await saveViewScope(viewId, Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, !v || !v.length ? "*" : v])), actor.id ?? undefined)
  if ("errors" in result) throw new Error(result.errors.join("\n"))
  revalidatePath("/", "layout")
}

// ---- dismissed suggestions --------------------------------------------------------

export async function setDismissed(formData: FormData) {
  await requireRole("editor")
  denyDemo()
  const kind = formData.get("kind")
  if (kind !== "integrations" && kind !== "views") throw new Error("Unknown kind")
  await store.state.setDismissed(kind, String(formData.get("id")), formData.get("dismissed") === "1")
  revalidatePath("/", "layout")
}

/** Removes a saved view (and its card); stays on the current page unless `redirectTo` is set (e.g. when on the view itself). */
export async function deleteView(formData: FormData) {
  const actor = await requireRole("editor")
  denyDemo()
  await removeView(String(formData.get("viewId")))
  await recordAudit(actor.id, "view.delete", String(formData.get("viewId")))
  revalidatePath("/", "layout")
  const to = formData.get("redirectTo")
  if (typeof to === "string" && to.startsWith("/")) redirect(to)
}

// ---- main dashboard (cards) -------------------------------------------------------

const cardIdOf = (formData: FormData) => {
  const id = formData.get("cardId")
  return typeof id === "string" && id ? id : undefined
}

/** Puts one of a view's cards on the dashboard (`cardId` omitted = its main card). */
export async function pinCard(formData: FormData) {
  await requireRole("editor")
  denyDemo()
  const result = await pin(String(formData.get("viewId")), cardIdOf(formData))
  if ("errors" in result) throw new Error(result.errors.join("\n"))
  revalidatePath("/", "layout")
}

/** Takes a card off the dashboard (`cardId` omitted = all of the view's cards); the view stays. */
export async function unpinCard(formData: FormData) {
  await requireRole("editor")
  denyDemo()
  await unpin(String(formData.get("viewId")), cardIdOf(formData))
  revalidatePath("/", "layout")
}

/** Positions after drag / resize. No revalidate — the grid already shows the new layout. */
export async function saveDashboardLayout(items: DashboardItem[]) {
  await requireRole("editor")
  denyDemo()
  const result = await saveLayout({ items })
  if ("errors" in result) throw new Error(result.errors.join("\n"))
}

// ---- scope pickers ----------------------------------------------------------------

/** A dependent dimension's values for the picker's current selection (cascade, e.g. workflows of the picked repositories). */
export async function loadDimensionChoice(key: string, scope: Scope) {
  await requireRole("viewer")
  return nativeDimensionChoice(key, scope)
}
