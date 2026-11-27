import "server-only"

import {
  buildCatalog,
  buildDiscovery,
  checkProgressEvent,
  checkScan,
  ScanProgressEventSchema,
  ScanResultSchema,
  summarizeScan,
  type SubmitScanResponse,
  getPrompt,
  PROMPTS,
  ViewSpecSchema,
  type Entity,
  type ViewSpec,
  type Widget,
} from "@devportal/core"
import * as store from "@devportal/core/server"
import { blocks, connectors } from "./plugins"

/**
 * Gateway = the Portal's server-side API. Used by pages (directly) and by
 * HTTP routes (which the MCP server calls). No AI here.
 */

export const portalUrl = () => process.env.DEVPORTAL_URL ?? "http://localhost:3000"

export async function getCatalog() {
  const configured = await store.configuredConnectorIds()
  return buildCatalog(
    connectors.list(),
    blocks.list().map((b) => b.manifest),
    (id) => (configured.has(id) ? "connected" : "mock"),
  )
}

/** First run: seed views from connector templates so the Portal is not empty. */
async function ensureSeeded() {
  if (await store.hasViewsFile()) return
  for (const c of connectors.list()) {
    // Only the connector's headline view; the rest stay in Browse views.
    const t = c.manifest.templates?.[0]
    if (t) await store.saveView({ ...t, createdBy: "seed" })
  }
}

export async function listViews(): Promise<ViewSpec[]> {
  await ensureSeeded()
  return store.listViews()
}

export async function getView(id: string) {
  await ensureSeeded()
  return store.getView(id)
}

export function findTemplate(id: string) {
  for (const c of connectors.list()) {
    const t = c.manifest.templates?.find((t) => t.id === id)
    if (t) return t
  }
}

/** Validates a view against the catalog (unknown blocks/connectors/resources). */
export function validateView(input: unknown): { view: ViewSpec } | { errors: string[] } {
  const parsed = ViewSpecSchema.safeParse(input)
  if (!parsed.success) return { errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }
  const errors: string[] = []
  for (const w of parsed.data.widgets) {
    const block = blocks.get(w.block)
    if (!block) errors.push(`widget ${w.id}: unknown block "${w.block}"`)
    else {
      const props = block.manifest.props.safeParse(w.props ?? {})
      if (!props.success) errors.push(`widget ${w.id}: invalid props — ${props.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`)
    }
    if (w.source) {
      const c = connectors.get(w.source.connector)
      const r = c?.manifest.resources.find((r) => r.id === w.source!.resource)
      if (!c) errors.push(`widget ${w.id}: unknown connector "${w.source.connector}"`)
      else if (!r) errors.push(`widget ${w.id}: connector "${c.manifest.id}" has no resource "${w.source.resource}"`)
      else if (block && block.manifest.accepts !== "any" && !block.manifest.accepts.includes(r.entity))
        errors.push(`widget ${w.id}: block "${w.block}" does not accept "${r.entity}"`)
    }
  }
  return errors.length ? { errors } : { view: parsed.data }
}

export async function fetchResource(connectorId: string, resource: string, params: Record<string, string> = {}) {
  const connector = connectors.require(connectorId)
  const credentials = await store.getCredentials(connectorId)
  // Live once the user has saved credentials; until then connectors serve mock data.
  const mode: "mock" | "live" = credentials ? "live" : "mock"
  const data = await connector.fetch(resource, params, { credentials, mode })
  return { data, mode, connected: !!credentials }
}

export interface ResolvedWidget {
  widget: Widget
  data: Entity[]
  error?: string
  mode?: "mock" | "live"
}

export async function resolveWidgets(view: ViewSpec): Promise<ResolvedWidget[]> {
  return Promise.all(
    view.widgets.map(async (widget): Promise<ResolvedWidget> => {
      if (!widget.source) return { widget, data: [] }
      try {
        const { data, mode } = await fetchResource(widget.source.connector, widget.source.resource, widget.source.params)
        return { widget, data, mode }
      } catch (err) {
        return { widget, data: [], error: (err as Error).message }
      }
    }),
  )
}

export async function getDiscovery() {
  const [scans, catalog] = await Promise.all([store.listScans(), getCatalog()])
  return { scans, catalog, discovery: buildDiscovery(scans, catalog) }
}

/** Validate (schema + deterministic checks) and store a scan submitted by an agent. */
export async function submitScan(input: unknown): Promise<SubmitScanResponse> {
  const parsed = ScanResultSchema.safeParse(input)
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }
  const { errors, warnings } = checkScan(parsed.data, connectors.list().map((c) => c.manifest.id))
  if (errors.length) return { ok: false, errors }
  // scannedAt is always the Portal's clock — agents tend to guess it.
  const scan = await store.saveScan({ ...parsed.data, scannedAt: new Date().toISOString() })
  await store.finishProgress(scan.repo.id, scan.repo.name, `${scan.apps.length} apps · ${scan.integrations.length} integrations · ${scan.proposals.length} proposals`)
  const { discovery } = await getDiscovery()
  const summary = summarizeScan(scan, discovery)
  const url = `${portalUrl()}/onboarding`
  const next = [
    summary.available.length && `Enter credentials for ${summary.available.join(", ")} at ${url} (tool request_credentials) — never in the chat.`,
    summary.proposed.length && `New connectors proposed: ${summary.proposed.join(", ")}. Build one from the devportal repo with the prompt build-connector (arg id).`,
    "Propose views with the prompt suggest-views.",
  ].filter((x): x is string => Boolean(x))
  return { ok: true, summary, warnings, onboardingUrl: url, next }
}

/** Validate and store a progress event reported by a scanning agent. */
export async function reportScanProgress(input: unknown) {
  const parsed = ScanProgressEventSchema.safeParse(input)
  if (!parsed.success) return { ok: false as const, errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }
  const errors = checkProgressEvent(parsed.data)
  if (errors.length) return { ok: false as const, errors }
  const progress = await store.appendProgress(parsed.data)
  return { ok: true as const, status: progress.status, events: progress.events.length, url: `${portalUrl()}/onboarding` }
}

export async function renderPrompt(name: string, args: Record<string, string> = {}) {
  const prompt = getPrompt(name)
  if (!prompt) return undefined
  const { scans, catalog, discovery } = await getDiscovery()
  return prompt.render({ catalog, scans, discovery, portalUrl: portalUrl(), args })
}

export const listPrompts = () => PROMPTS.map(({ name, description, args }) => ({ name, description, args: args ?? [] }))

export { store }
