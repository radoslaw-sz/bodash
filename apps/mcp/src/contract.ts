import { viewContract } from "@bodash/core"
import { z } from "zod"

/**
 * Tool input schemas for views, built from the Portal's own JSON schemas at
 * start-up so this server never lags behind the Portal it talks to. Objects
 * are loose: fields this server does not know pass through to the Portal,
 * which is the only place that validates (validateView, /api/data). Without
 * a reachable Portal the schemas built into this server are used, and tool
 * results say so.
 */

type Json = unknown

/** Drops `additionalProperties: false` everywhere, so unknown fields are kept, never stripped. */
export function looseSchema(json: Json): Json {
  if (Array.isArray(json)) return json.map(looseSchema)
  if (!json || typeof json !== "object") return json
  return Object.fromEntries(Object.entries(json).filter(([k, v]) => !(k === "additionalProperties" && v === false)).map(([k, v]) => [k, looseSchema(v)]))
}

export const zodFromJson = (json: Json): z.ZodType => z.fromJSONSchema(looseSchema(json) as Parameters<typeof z.fromJSONSchema>[0])

/** The ViewSpec schema without `id` (update_view takes the id separately). */
export function withoutId(json: Json): Json {
  const s = json as { properties?: Record<string, unknown>; required?: string[] }
  const { id: _id, ...properties } = s.properties ?? {}
  return { ...s, properties, required: (s.required ?? []).filter((k) => k !== "id") }
}

export interface ContractSchemas {
  viewSpec: z.ZodType
  viewSpecUpdate: z.ZodType
  range: z.ZodType
  transform: z.ZodType
  /** What save_sandbox_block accepts. */
  sandboxBlock: z.ZodType
  /** Shown with view tool results when the schemas are not the Portal's own or differ from this build. */
  warning?: string
}

interface CatalogContract {
  version?: string
  schemaHash?: string
  schemas?: { viewSpec?: Json; range?: Json; transform?: Json; sandboxBlock?: Json }
}

export function buildContract(remote: CatalogContract | undefined): ContractSchemas {
  const built = viewContract()
  const live = remote?.schemas?.viewSpec && remote.schemas.range && remote.schemas.transform ? remote.schemas : undefined
  const src = live ?? built
  let warning: string | undefined
  if (!live)
    warning = "The Portal was not reachable when this MCP server started, so it uses its built-in view schema, which may be older than the Portal's. Unknown fields still pass through; reconnect the MCP server once the Portal runs."
  else if (remote?.schemaHash && remote.schemaHash !== built.schemaHash)
    warning = `This MCP server was built for view schema ${built.schemaHash}, the Portal${remote.version ? ` ${remote.version}` : ""} has ${remote.schemaHash}. Tool schemas come from the Portal, so this works; update the BoDash plugin to match.`
  return {
    viewSpec: zodFromJson(src.viewSpec),
    viewSpecUpdate: zodFromJson(withoutId(src.viewSpec)),
    range: zodFromJson(src.range),
    transform: zodFromJson(src.transform),
    // Portals before sandbox blocks have no schema for them: the built-in one is used (the Portal still validates).
    sandboxBlock: zodFromJson(remote?.schemas?.sandboxBlock ?? built.sandboxBlock),
    warning,
  }
}

/** Fetches the Portal's contract (2 s timeout); undefined when the Portal is not reachable. */
export async function fetchContract(portalUrl: string, token?: string): Promise<CatalogContract | undefined> {
  try {
    const res = await fetch(new URL("/api/catalog", portalUrl), { signal: AbortSignal.timeout(2000), headers: token ? { authorization: `Bearer ${token}` } : {} })
    return res.ok ? ((await res.json()) as CatalogContract) : undefined
  } catch {
    return undefined
  }
}
