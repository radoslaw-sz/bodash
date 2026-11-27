"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { DEMO_SCAN_RESULT } from "@devportal/core"
import { findTemplate, store, submitScan } from "@/lib/gateway"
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

export async function loadDemoScan() {
  const result = await submitScan({ ...DEMO_SCAN_RESULT, scannedAt: new Date().toISOString() })
  if (!result.ok) throw new Error(result.errors.join("\n"))
  revalidatePath("/", "layout")
}

export async function deleteScan(formData: FormData) {
  const repoId = String(formData.get("repoId"))
  await Promise.all([store.deleteScan(repoId), store.deleteProgress(repoId)])
  revalidatePath("/", "layout")
}

export async function dismissProgress(formData: FormData) {
  await store.deleteProgress(String(formData.get("repoId")))
  revalidatePath("/", "layout")
}

export async function addTemplateView(formData: FormData) {
  const template = findTemplate(String(formData.get("templateId")))
  if (!template) throw new Error("Unknown template")
  await store.saveView({ ...template, createdBy: "template" })
  revalidatePath("/", "layout")
  redirect(`/views/${template.id}`)
}

export async function deleteView(formData: FormData) {
  await store.deleteView(String(formData.get("viewId")))
  revalidatePath("/", "layout")
  redirect("/")
}
