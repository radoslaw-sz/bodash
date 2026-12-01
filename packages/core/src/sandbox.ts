import { z } from "zod"
import { RangeSchema, resolveRange, type Range } from "./transform"
export type { Range } from "./transform"
import type { DataSource, Widget } from "./view"

/**
 * Sandbox blocks: block code written by AI (through MCP) for views the block
 * catalog cannot express. The Portal compiles the code when it is saved and
 * renders it in an isolated iframe (opaque origin, CSP `default-src 'none'`);
 * the block sees only its widget's rows, sent through a MessagePort — never
 * tokens, connector clients or the Portal's DOM.
 *
 * A widget uses one through the generic `sandbox` block:
 *   { block: "sandbox", props: { blockId, version, props }, source, sources }
 * `source` feeds the input `main`, `sources[name]` the other declared inputs.
 * Versions are immutable (append-only) and always pinned by the widget.
 *
 * Storage goes only through `SandboxBlockStore` (file implementation in
 * `@bodash/core/server`; a database later) — nothing else assumes a local
 * file system or a single process.
 */

export * from "./sandbox-limits"
import { MAIN_INPUT, SANDBOX_BLOCK, SANDBOX_LIMITS } from "./sandbox-limits"

const KEBAB = /^[a-z0-9][a-z0-9-]*$/
const INPUT_NAME = /^[a-z][a-zA-Z0-9]*$/
const SandboxShapeSchema = z.enum(["list", "grouped", "series"])

export const SandboxInputSchema = z.object({
  shapes: z.array(SandboxShapeSchema).min(1).describe("Data shapes this input accepts (list = entities, series = { bucket, metrics }, grouped = { key, items })"),
  description: z.string().optional().describe("What the block expects in this input, e.g. 'commits of the last 30 days'"),
})

/**
 * A field the block's props name, as a path into the props: `x`, `series[].field`.
 * `input` says which input's fields it must exist in (default: main).
 */
export const SandboxFieldRefSchema = z.union([
  z.string().min(1),
  z.object({ input: z.string().regex(INPUT_NAME), path: z.string().min(1) }),
])
export type SandboxFieldRef = z.infer<typeof SandboxFieldRefSchema>

export const SandboxExampleSchema = z.object({
  name: z.string().min(1),
  props: z.record(z.string(), z.unknown()).default({}),
  inputs: z.record(z.string(), z.object({ shape: SandboxShapeSchema.optional(), rows: z.array(z.record(z.string(), z.unknown())) })).default({}),
})

/** What the author (AI through MCP) sends to save a new version. */
export const SandboxBlockInputSchema = z
  .object({
    id: z.string().regex(KEBAB, "kebab-case id").max(64).describe("Block id, kebab-case, e.g. 'commit-heatmap'. Saving an existing id adds a version."),
    title: z.string().min(1).max(120),
    description: z.string().min(1).max(2000).describe("What the block shows and when to use it — read by AI when it picks a block"),
    code: z
      .string()
      .min(1)
      .refine((c) => new TextEncoder().encode(c).length <= SANDBOX_LIMITS.codeBytes, `code is larger than ${SANDBOX_LIMITS.codeBytes / 1024} KB`)
      .describe("TSX module; `export default function Block({ props, inputs, theme })`. Imports only from the allowed list."),
    props: z
      .record(z.string(), z.unknown())
      .default({ type: "object", properties: {} })
      .describe("JSON Schema (type: object) of the props a widget passes to the block"),
    inputs: z
      .record(z.string().regex(INPUT_NAME, "input name: camelCase identifier"), SandboxInputSchema)
      .default({})
      .describe("Data inputs. 'main' is fed by the widget's `source`, any other name by `sources[name]`. Empty = a block without data."),
    fieldRefs: z
      .array(SandboxFieldRefSchema)
      .default([])
      .describe("Paths into props whose values are field names of an input (e.g. 'valueField', 'series[].field' or { input: 'deploys', path: 'statusField' }) — checked when a widget is saved"),
    examples: z.array(SandboxExampleSchema).min(1).max(5).describe("Example props + a few rows per input: shown in the catalog and checked against fieldRefs"),
  })
  .superRefine((b, ctx) => {
    for (const ref of b.fieldRefs) {
      const input = typeof ref === "string" ? MAIN_INPUT : ref.input
      if (!b.inputs[input]) ctx.addIssue({ code: "custom", path: ["fieldRefs"], message: `field ref "${typeof ref === "string" ? ref : ref.path}" points at input "${input}", which the block does not declare` })
    }
    b.examples.forEach((ex, i) => {
      for (const name of Object.keys(ex.inputs))
        if (!b.inputs[name]) ctx.addIssue({ code: "custom", path: ["examples", i, "inputs", name], message: `unknown input "${name}"` })
    })
  })
export type SandboxBlockInput = z.output<typeof SandboxBlockInputSchema>

export const SandboxCompiledSchema = z.object({
  js: z.string(),
  css: z.string(),
  /** sha256 of `js`, base64 — the CSP hash of the block's script. */
  sha256: z.string(),
})
export type SandboxCompiled = z.infer<typeof SandboxCompiledSchema>

export const SandboxAuthorSchema = z.object({
  kind: z.enum(["ai", "user"]).default("ai"),
  /** e.g. the MCP client name. */
  name: z.string().optional(),
})

/** One saved, immutable version. */
export const SandboxBlockVersionSchema = z.object({
  id: z.string(),
  version: z.number().int().min(1),
  title: z.string(),
  description: z.string(),
  code: z.string(),
  props: z.record(z.string(), z.unknown()),
  inputs: z.record(z.string(), SandboxInputSchema),
  fieldRefs: z.array(SandboxFieldRefSchema),
  examples: z.array(SandboxExampleSchema),
  compiled: SandboxCompiledSchema,
  author: SandboxAuthorSchema,
  createdAt: z.string(),
})
export type SandboxBlockVersion = z.infer<typeof SandboxBlockVersionSchema>
/** A version without its code — what listings return. */
export type SandboxBlockSummary = Omit<SandboxBlockVersion, "code" | "compiled"> & { sha256: string }

export const summarizeSandboxBlock = ({ code: _code, compiled, ...rest }: SandboxBlockVersion): SandboxBlockSummary => ({ ...rest, sha256: compiled.sha256 })

/** A store refused a save: too many blocks or versions. */
export class SandboxLimitError extends Error {
  constructor(
    message: string,
    readonly limit: "blocks" | "versions",
  ) {
    super(message)
    this.name = "SandboxLimitError"
  }
}

/**
 * Where sandbox blocks live. Versions are append-only: `save` hands out the
 * next number (never reused, also after `removeVersion`), saved versions never
 * change. The store knows nothing about views — whether a version is in use is
 * the Portal's check before it removes one.
 */
export interface SandboxBlockStore {
  /** Saves the next version of `input.id`; throws `SandboxLimitError` over the limits. */
  save(input: SandboxBlockInput, compiled: SandboxCompiled, author: z.input<typeof SandboxAuthorSchema>): Promise<SandboxBlockVersion>
  /** One version; the newest when `version` is omitted. */
  get(id: string, version?: number): Promise<SandboxBlockVersion | undefined>
  /** The newest version of every block. */
  list(): Promise<SandboxBlockVersion[]>
  /** Every existing version of a block, oldest first. */
  versions(id: string): Promise<SandboxBlockVersion[]>
  /** Removes one version (its number is not handed out again). */
  removeVersion(id: string, version: number): Promise<boolean>
  /** Removes the block with all its versions. */
  remove(id: string): Promise<boolean>
}

// ── Widgets ────────────────────────────────────────────────────────────────

/** Props of the generic `sandbox` block. */
export const SandboxWidgetPropsSchema = z.object({
  blockId: z.string().regex(KEBAB).describe("Sandbox block id (list_sandbox_blocks)"),
  version: z.number().int().min(1).describe("Pinned version — a new version changes nothing until the widget is updated"),
  props: z.record(z.string(), z.unknown()).default({}).describe("Props for the block, matching its props schema"),
})
export type SandboxWidgetProps = z.output<typeof SandboxWidgetPropsSchema>

/** The data sources of a widget by input name: `source` → main, then `sources`. */
export function widgetSources(w: Pick<Widget, "source" | "sources">): [string, DataSource][] {
  return [...(w.source ? [[MAIN_INPUT, w.source] as [string, DataSource]] : []), ...Object.entries(w.sources ?? {})]
}

/** Values a props path points at: `x`, `series[].field`, `a.b[].c`. Non-strings are skipped. */
export function resolvePropsPath(props: unknown, path: string): string[] {
  let current: unknown[] = [props]
  for (const raw of path.split(".")) {
    const many = raw.endsWith("[]")
    const key = many ? raw.slice(0, -2) : raw
    const next: unknown[] = []
    for (const c of current) {
      if (!c || typeof c !== "object") continue
      const v = (c as Record<string, unknown>)[key]
      if (many) {
        if (Array.isArray(v)) next.push(...v)
      } else if (v !== undefined) next.push(v)
    }
    current = next
  }
  return current.filter((v): v is string => typeof v === "string")
}

/** Field names, per input, that a widget's block props point at. */
export function sandboxFieldRefs(refs: SandboxFieldRef[], props: unknown): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const ref of refs) {
    const input = typeof ref === "string" ? MAIN_INPUT : ref.input
    const path = typeof ref === "string" ? ref : ref.path
    out.set(input, [...(out.get(input) ?? []), ...resolvePropsPath(props, path)])
  }
  return out
}

// ── Bridge (portal.query) ──────────────────────────────────────────────────

const DAY = 86_400_000

/** Problems with a range a block asks for through `portal.query`; empty = allowed. */
export function checkQueryRange(range: Range, now: number = Date.now()): string[] {
  const max = SANDBOX_LIMITS.queryRangeDays
  const maxMs = max * DAY
  if (range.last) {
    const [, n, unit] = /^(\d+)([hdw])$/.exec(range.last)!
    if (Number(n) * { h: 3_600_000, d: DAY, w: 7 * DAY }[unit as "h" | "d" | "w"] > maxMs) return [`range.last is longer than ${max}d`]
  }
  const r = resolveRange(range, now)
  const since = r?.since ? Date.parse(r.since) : undefined
  const until = r?.until ? Date.parse(r.until) : now
  if (since === undefined) return [`range must have 'last' or 'since' (at most ${max}d back)`]
  // `last` in days starts at midnight UTC; relative `since` is exact — both allowed back to midnight 90 days ago.
  if (since < now - (now % DAY) - maxMs) return [`range reaches further back than ${max}d`]
  if (until < since) return ["range ends before it starts"]
  if (until - since > maxMs) return [`range is wider than ${max}d`]
  return []
}

/** Messages the host sends into a frame (through the MessagePort). */
export const HostMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("init"),
    props: z.record(z.string(), z.unknown()),
    inputs: z.record(z.string(), z.unknown()),
    theme: z.enum(["light", "dark"]),
  }),
  z.object({ type: z.literal("theme"), theme: z.enum(["light", "dark"]) }),
  z.object({ type: z.literal("query-result"), id: z.number(), ok: z.boolean(), result: z.unknown().optional(), error: z.string().optional() }),
])
export type HostMessage = z.infer<typeof HostMessageSchema>

/** Messages a frame sends to its host; anything else is ignored. */
export const FrameMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("rendered") }),
  z.object({ type: z.literal("heartbeat") }),
  z.object({ type: z.literal("error"), message: z.string().max(2000) }),
  z.object({ type: z.literal("resize"), height: z.number().min(0).max(10_000) }),
  z.object({ type: z.literal("query"), id: z.number().int(), input: z.string().max(64), range: RangeSchema }),
])
export type FrameMessage = z.infer<typeof FrameMessageSchema>

/** Body of POST /api/blocks/query (and /api/sandbox/query). */
export const SandboxQuerySchema = z.object({
  viewId: z.string(),
  widgetId: z.string(),
  input: z.string(),
  range: RangeSchema,
})
export type SandboxQuery = z.infer<typeof SandboxQuerySchema>

/**
 * Whether a frame may run this query: the widget is a sandbox widget of the
 * view, the input is one it declares a source for, and only the range is
 * replaced (at most `queryRangeDays`). Returns the source to read, with the
 * new range, or the reasons it is refused (`status` 403: not this widget's
 * data; 422: a range out of bounds).
 */
export function authorizeSandboxQuery(
  widget: Widget | undefined,
  query: Pick<SandboxQuery, "input" | "range">,
  now: number = Date.now(),
): { source: DataSource } | { status: 403 | 422; errors: string[] } {
  return authorizeInputQuery(widget, query, (block) => block === SANDBOX_BLOCK, now)
}

/**
 * `authorizeSandboxQuery` for any block: `canQuery(block)` says whether the
 * widget's block may re-read its inputs (sandbox blocks, catalog blocks with
 * `query: true`). Same rules otherwise: own input, range ≤ `queryRangeDays`.
 */
export function authorizeInputQuery(
  widget: Widget | undefined,
  query: Pick<SandboxQuery, "input" | "range">,
  canQuery: (block: string) => boolean,
  now: number = Date.now(),
): { source: DataSource } | { status: 403 | 422; errors: string[] } {
  if (!widget || !canQuery(widget.block)) return { status: 403, errors: ["not a widget of this view that may query its inputs"] }
  const source = widgetSources(widget).find(([name]) => name === query.input)?.[1]
  if (!source) return { status: 403, errors: [`input "${query.input}" is not one of this widget's sources (${widgetSources(widget).map(([n]) => n).join(", ") || "none"})`] }
  const errors = checkQueryRange(query.range, now)
  if (errors.length) return { status: 422, errors }
  // Only the window changes; the range field stays the widget's own.
  const { field: _field, ...range } = query.range
  return { source: { ...source, range: { ...range, ...(source.range?.field ? { field: source.range.field } : {}) } } }
}

// ── Shared by every SandboxBlockStore ───────────────────────────────────────

/** The stored form of a new version. */
export function sandboxVersion(input: SandboxBlockInput, compiled: SandboxCompiled, author: z.input<typeof SandboxAuthorSchema>, version: number, now: Date = new Date()): SandboxBlockVersion {
  return SandboxBlockVersionSchema.parse({
    id: input.id,
    version,
    title: input.title,
    description: input.description,
    code: input.code,
    props: input.props,
    inputs: input.inputs,
    fieldRefs: input.fieldRefs,
    examples: input.examples,
    compiled,
    author: SandboxAuthorSchema.parse(author),
    createdAt: now.toISOString(),
  })
}

/** Throws `SandboxLimitError` when saving one more version would exceed the limits. */
export function checkSandboxLimits(id: string, existingVersions: number, existingBlocks: number): void {
  if (!existingVersions && existingBlocks >= SANDBOX_LIMITS.blocks) throw new SandboxLimitError(`at most ${SANDBOX_LIMITS.blocks} sandbox blocks — delete one first`, "blocks")
  if (existingVersions >= SANDBOX_LIMITS.versionsPerBlock)
    throw new SandboxLimitError(`block "${id}" has ${existingVersions} versions (limit ${SANDBOX_LIMITS.versionsPerBlock}) — delete unused ones first`, "versions")
}
