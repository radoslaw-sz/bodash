import "server-only"
import {
  outputFields,
  resolvePropsPath,
  SANDBOX_BLOCK,
  SandboxBlockInputSchema,
  SandboxLimitError,
  sandboxFieldRefs,
  SandboxWidgetPropsSchema,
  shapeOf,
  validateSource,
  widgetSources,
  type SandboxBlockStore,
  type SandboxBlockVersion,
  type ViewSpec,
  type Widget,
} from "@bodash/core"
import { createFileSandboxBlockStore, DemoReadOnlyError, listViews } from "@bodash/core/server"
import { isDemo } from "./demo"
import { compileSandboxBlock } from "@bodash/sandbox/compile"
import { blockCssInput, runtimeHash } from "@bodash/sandbox/runtime"
import { z } from "zod"
import { connectors } from "./plugins"

/**
 * Sandbox blocks on the Portal side: saving (validate → compile → store),
 * checking widgets that use them, who uses which version. Storage goes only
 * through `SandboxBlockStore` — this file is the one place that picks the
 * implementation (files in `.bodash/blocks` today).
 */

/** No saved blocks on the public demo, and no way to compile one. */
function readOnlySandboxStore(): SandboxBlockStore {
  const deny = async (): Promise<never> => {
    throw new DemoReadOnlyError()
  }
  return {
    save: deny,
    get: async () => undefined,
    list: async () => [],
    versions: async () => [],
    removeVersion: deny,
    remove: deny,
  }
}

let blockStore: SandboxBlockStore | undefined
export const getSandboxBlockStore = (): SandboxBlockStore => (blockStore ??= isDemo() ? readOnlySandboxStore() : createFileSandboxBlockStore())

/** What widgets need to render sandbox frames (passed to blocks as `env.sandbox`). */
export const sandboxEnv = () => ({ runtimeHash, origin: process.env.BODASH_SANDBOX_ORIGIN || undefined })

export const versionKey = (id: string, version: number) => `${id}@${version}`
export type SandboxLookup = Map<string, SandboxBlockVersion>

/** The block versions the widgets point at (missing ones are left out — the check reports them). */
export async function sandboxLookup(widgets: Widget[]): Promise<SandboxLookup> {
  const keys = new Map<string, [string, number]>()
  for (const w of widgets) {
    if (w.block !== SANDBOX_BLOCK) continue
    const p = SandboxWidgetPropsSchema.safeParse(w.props ?? {})
    if (p.success) keys.set(versionKey(p.data.blockId, p.data.version), [p.data.blockId, p.data.version])
  }
  const store = getSandboxBlockStore()
  const found = await Promise.all([...keys].map(async ([k, [id, v]]) => [k, await store.get(id, v)] as const))
  return new Map(found.filter((e): e is [string, SandboxBlockVersion] => !!e[1]))
}

const schemas = new Map<string, z.ZodType>()
/** The zod schema of a version's props (JSON Schema → zod, cached: versions never change). */
function propsSchema(b: Pick<SandboxBlockVersion, "id" | "version" | "props">): z.ZodType {
  const key = versionKey(b.id, b.version)
  let s = schemas.get(key)
  if (!s) schemas.set(key, (s = z.fromJSONSchema(b.props as Parameters<typeof z.fromJSONSchema>[0])))
  return s
}

const issues = (e: z.ZodError) => e.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")

/** Problems of a widget that uses block "sandbox"; empty = fits. */
export function checkSandboxWidget(w: Widget, lookup: SandboxLookup): string[] {
  const p = SandboxWidgetPropsSchema.safeParse(w.props ?? {})
  if (!p.success) return [`invalid props — ${issues(p.error)} (sandbox widgets take { blockId, version, props })`]
  const block = lookup.get(versionKey(p.data.blockId, p.data.version))
  if (!block) return [`sandbox block "${p.data.blockId}" has no version ${p.data.version} (list_sandbox_blocks)`]
  const errors: string[] = []
  const props = propsSchema(block).safeParse(p.data.props)
  if (!props.success) errors.push(`invalid props.props for "${block.id}" v${block.version} — ${issues(props.error)}`)

  const sources = new Map(widgetSources(w))
  for (const name of Object.keys(block.inputs))
    if (!sources.has(name)) errors.push(name === "main" ? `input "main" needs the widget's source` : `input "${name}" needs sources.${name}`)
  for (const name of sources.keys())
    if (!block.inputs[name]) errors.push(`${name === "main" ? "source" : `sources.${name}`}: block "${block.id}" has no input "${name}" (inputs: ${Object.keys(block.inputs).join(", ") || "none"})`)

  const refs = props.success ? sandboxFieldRefs(block.fieldRefs, p.data.props) : new Map<string, string[]>()
  for (const [name, source] of sources) {
    const input = block.inputs[name]
    if (!input) continue
    const at = name === "main" ? "source" : `sources.${name}`
    const c = connectors.get(source.connector)
    const r = c?.manifest.resources.find((r) => r.id === source.resource)
    if (!c) {
      errors.push(`${at}: unknown connector "${source.connector}"`)
      continue
    }
    if (!r) {
      errors.push(`${at}: connector "${c.manifest.id}" has no resource "${source.resource}"`)
      continue
    }
    const sourceErrors = validateSource(r.entity, source)
    errors.push(...sourceErrors.map((e) => `${at}.${e}`))
    const shape = shapeOf(source.transform)
    if (!(input.shapes as string[]).includes(shape)) errors.push(`${at}: input "${name}" of "${block.id}" takes ${input.shapes.join(" / ")} data, the transform produces ${shape}`)
    else if (!sourceErrors.length) {
      const fields = outputFields(r.entity, source.transform).map((f) => f.name)
      for (const ref of new Set(refs.get(name) ?? []))
        if (!fields.includes(ref)) errors.push(`props refer to field "${ref}" of input "${name}", which the data does not have (fields: ${fields.join(", ")})`)
    }
  }
  return errors
}

/** Every widget of saved views (and their cards) that uses a sandbox block, by `id@version`. */
export async function sandboxUsage(views?: ViewSpec[]): Promise<Map<string, { viewId: string; widgetId: string }[]>> {
  const usage = new Map<string, { viewId: string; widgetId: string }[]>()
  for (const view of views ?? (await listViews())) {
    const widgets = [...view.widgets.map((w) => ({ w, id: w.id })), ...(view.cards ?? []).flatMap((c) => c.widgets.map((w) => ({ w, id: `card:${c.id}:${w.id}` })))]
    for (const { w, id } of widgets) {
      if (w.block !== SANDBOX_BLOCK) continue
      const p = SandboxWidgetPropsSchema.safeParse(w.props ?? {})
      if (!p.success) continue
      const key = versionKey(p.data.blockId, p.data.version)
      usage.set(key, [...(usage.get(key) ?? []), { viewId: view.id, widgetId: id }])
    }
  }
  return usage
}

const describeUsers = (users: { viewId: string; widgetId: string }[]) => users.map((u) => `${u.viewId}/${u.widgetId}`).join(", ")

/** Validates, compiles and stores the next version of a block. Errors are for the author (AI) to fix. */
export async function saveSandboxBlock(input: unknown, author: { kind?: "ai" | "user"; name?: string } = {}): Promise<{ block: SandboxBlockVersion } | { status: number; errors: string[] }> {
  const parsed = SandboxBlockInputSchema.safeParse(input)
  if (!parsed.success) return { status: 422, errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }
  const b = parsed.data
  const errors: string[] = []

  let schema: z.ZodType | undefined
  if ((b.props as { type?: unknown }).type !== "object") errors.push(`props: a JSON Schema with type "object"`)
  else
    try {
      schema = z.fromJSONSchema(b.props as Parameters<typeof z.fromJSONSchema>[0])
    } catch (err) {
      errors.push(`props: not a usable JSON Schema — ${(err as Error).message}`)
    }
  b.examples.forEach((ex, i) => {
    if (schema) {
      const r = schema.safeParse(ex.props)
      if (!r.success) errors.push(`examples[${i}].props: ${issues(r.error)}`)
    }
    for (const ref of b.fieldRefs) {
      const name = typeof ref === "string" ? "main" : ref.input
      const rows = ex.inputs[name]?.rows ?? []
      if (!rows.length) continue
      for (const field of resolvePropsPath(ex.props, typeof ref === "string" ? ref : ref.path))
        if (!rows.some((row) => field in row)) errors.push(`examples[${i}]: props point at field "${field}", which the example rows of input "${name}" do not have`)
    }
  })
  if (errors.length) return { status: 422, errors }

  const compiled = await compileSandboxBlock(b.code, { blockCssInput })
  if (!compiled.ok) return { status: 422, errors: compiled.errors.map((e) => `code: ${e}`) }

  try {
    return { block: await getSandboxBlockStore().save(b, compiled.compiled, { kind: author.kind ?? "ai", name: author.name }) }
  } catch (err) {
    if (!(err instanceof SandboxLimitError)) throw err
    if (err.limit === "blocks") return { status: 409, errors: [err.message] }
    const [versions, usage] = await Promise.all([getSandboxBlockStore().versions(b.id), sandboxUsage()])
    const unused = versions.filter((v) => !usage.has(versionKey(v.id, v.version))).map((v) => v.version)
    return {
      status: 409,
      errors: [`${err.message}. Unused versions (safe to delete with delete_sandbox_block { id, version }): ${unused.join(", ") || "none — update widgets to a newer version first"}`],
    }
  }
}

/** Removes one version (refused while a widget uses it) or the whole block (refused while any version is used, unless forced). */
export async function removeSandboxBlock(id: string, opts: { version?: number; force?: boolean } = {}): Promise<{ ok: true } | { status: number; errors: string[] }> {
  const store = getSandboxBlockStore()
  const usage = await sandboxUsage()
  if (opts.version !== undefined) {
    const users = usage.get(versionKey(id, opts.version))
    if (users?.length) return { status: 409, errors: [`version ${opts.version} of "${id}" is used by ${describeUsers(users)} — update those widgets first`] }
    return (await store.removeVersion(id, opts.version)) ? { ok: true } : { status: 404, errors: [`"${id}" has no version ${opts.version}`] }
  }
  const users = [...usage].filter(([k]) => k.startsWith(`${id}@`)).flatMap(([, u]) => u)
  if (users.length && !opts.force) return { status: 409, errors: [`"${id}" is used by ${describeUsers(users)} — pass force to delete it anyway (those widgets will show an error)`] }
  return (await store.remove(id)) ? { ok: true } : { status: 404, errors: [`no sandbox block "${id}"`] }
}
