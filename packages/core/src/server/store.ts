import { existsSync } from "node:fs"
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { z } from "zod"
import type { Credentials } from "../connector"
import { repoSlug, SCAN_SCHEMA_VERSION, ScanResultSchema, type ScanResult } from "../scan"
import { ViewSpecSchema, type ViewSpec, type ViewSpecInput } from "../view"

/**
 * File-based store (JSON in `.devportal/`). Good enough for a local,
 * single-user portal; can be swapped for a DB behind the same functions.
 *
 *   views.json   — ViewSpec[]
 *   scans/<repo>.json — last ScanResult per repo (discovery)
 *   config.json  — connector credentials (gitignored!)
 */

function findWorkspaceRoot(start: string): string {
  let dir = start
  while (true) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return start
    dir = parent
  }
}

export function dataDir(): string {
  return process.env.DEVPORTAL_DATA_DIR ?? path.join(findWorkspaceRoot(process.cwd()), ".devportal")
}

async function readJson<T>(file: string, schema: z.ZodType<T>, fallback: T): Promise<T> {
  try {
    const raw = await readFile(path.join(dataDir(), file), "utf8")
    return schema.parse(JSON.parse(raw))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return fallback
    throw err
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  const target = path.join(dataDir(), file)
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, JSON.stringify(value, null, 2) + "\n")
}

// ---- views ---------------------------------------------------------------

const ViewsFileSchema = z.object({ views: z.array(ViewSpecSchema) })

export async function hasViewsFile(): Promise<boolean> {
  return existsSync(path.join(dataDir(), "views.json"))
}

export async function listViews(): Promise<ViewSpec[]> {
  return (await readJson("views.json", ViewsFileSchema, { views: [] })).views
}

export async function getView(id: string): Promise<ViewSpec | undefined> {
  return (await listViews()).find((v) => v.id === id)
}

export async function saveView(input: ViewSpecInput): Promise<ViewSpec> {
  const view = ViewSpecSchema.parse({ ...input, updatedAt: new Date().toISOString() })
  const views = await listViews()
  const idx = views.findIndex((v) => v.id === view.id)
  if (idx >= 0) views[idx] = view
  else views.push(view)
  await writeJson("views.json", { views })
  return view
}

export async function deleteView(id: string): Promise<boolean> {
  const views = await listViews()
  const next = views.filter((v) => v.id !== id)
  await writeJson("views.json", { views: next })
  return next.length !== views.length
}

// ---- scans (one file per repo) ----------------------------------------------

const SCANS_DIR = "scans"

async function migrateLegacyScan(): Promise<void> {
  const legacy = path.join(dataDir(), "scan.json")
  if (!existsSync(legacy)) return
  try {
    const raw = JSON.parse(await readFile(legacy, "utf8")) as Record<string, unknown> & { repo?: Record<string, unknown> }
    // v1 → v2: repo.id was missing, apps had a single deployTarget, evidence was string[].
    const repo = raw.repo ?? {}
    const v2 = {
      ...raw,
      schemaVersion: SCAN_SCHEMA_VERSION,
      repo: { ...repo, id: repo.id ?? repo.name ?? "legacy" },
      apps: ((raw.apps as Record<string, unknown>[] | undefined) ?? []).map(({ deployTarget, ...a }) => ({
        ...a,
        deployTargets: deployTarget ? [deployTarget] : [],
      })),
      integrations: ((raw.integrations as Record<string, unknown>[] | undefined) ?? []).map((i) => ({
        category: "other",
        ...i,
        evidence: ((i.evidence as unknown[]) ?? []).map((e) => (typeof e === "string" ? { path: e } : e)),
      })),
    }
    await saveScan(v2)
  } catch {
    // Unreadable legacy file — drop it, a rescan is cheap.
  }
  await rm(legacy, { force: true })
}

export async function listScans(): Promise<ScanResult[]> {
  await migrateLegacyScan()
  const dir = path.join(dataDir(), SCANS_DIR)
  if (!existsSync(dir)) return []
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json"))
  const scans = await Promise.all(files.map((f) => readJson(path.join(SCANS_DIR, f), ScanResultSchema.nullable(), null)))
  return scans
    .filter((s): s is ScanResult => s !== null)
    .sort((a, b) => (b.scannedAt ?? "").localeCompare(a.scannedAt ?? ""))
}

export async function getScan(repoId: string): Promise<ScanResult | null> {
  await migrateLegacyScan()
  return readJson(path.join(SCANS_DIR, `${repoSlug(repoId)}.json`), ScanResultSchema.nullable(), null)
}

/** Upsert by repo id. Validates against the schema; does not run checkScan (the gateway does). */
export async function saveScan(input: unknown): Promise<ScanResult> {
  const scan = ScanResultSchema.parse(input)
  scan.scannedAt ??= new Date().toISOString()
  await writeJson(path.join(SCANS_DIR, `${repoSlug(scan.repo.id)}.json`), scan)
  return scan
}

export async function deleteScan(repoId: string): Promise<boolean> {
  const file = path.join(dataDir(), SCANS_DIR, `${repoSlug(repoId)}.json`)
  if (!existsSync(file)) return false
  await rm(file)
  return true
}

// ---- connector config ------------------------------------------------------

const ConfigSchema = z.object({
  connectors: z.record(z.string(), z.object({ credentials: z.record(z.string(), z.string()) })),
})
type Config = z.infer<typeof ConfigSchema>

async function readConfig(): Promise<Config> {
  return readJson("config.json", ConfigSchema, { connectors: {} })
}

export async function getCredentials(connectorId: string): Promise<Credentials | undefined> {
  return (await readConfig()).connectors[connectorId]?.credentials
}

export async function setCredentials(connectorId: string, credentials: Credentials): Promise<void> {
  const config = await readConfig()
  config.connectors[connectorId] = { credentials }
  await writeJson("config.json", config)
}

export async function configuredConnectorIds(): Promise<Set<string>> {
  return new Set(Object.keys((await readConfig()).connectors))
}
