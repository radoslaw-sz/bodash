import { existsSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { z } from "zod"
import type { Credentials } from "../connector"
import { ScanResultSchema, type ScanResult } from "../scan"
import { ViewSpecSchema, type ViewSpec, type ViewSpecInput } from "../view"

/**
 * File-based store (JSON in `.devportal/`). Good enough for a local,
 * single-user portal; can be swapped for a DB behind the same functions.
 *
 *   views.json   — ViewSpec[]
 *   scan.json    — last ScanResult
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
  await mkdir(dataDir(), { recursive: true })
  await writeFile(path.join(dataDir(), file), JSON.stringify(value, null, 2) + "\n")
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

// ---- scan ----------------------------------------------------------------

export async function getScan(): Promise<ScanResult | null> {
  return readJson("scan.json", ScanResultSchema.nullable(), null)
}

export async function saveScan(input: unknown): Promise<ScanResult> {
  const scan = ScanResultSchema.parse(input)
  scan.scannedAt ??= new Date().toISOString()
  await writeJson("scan.json", scan)
  return scan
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
