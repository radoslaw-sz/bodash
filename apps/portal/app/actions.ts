"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { DEMO_SCAN_RESULT } from "@devportal/core"
import { findTemplate, store } from "@/lib/gateway"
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
  await store.saveScan({ ...DEMO_SCAN_RESULT, scannedAt: new Date().toISOString() })
  revalidatePath("/onboarding")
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
