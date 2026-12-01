import type { NextRequest } from "next/server"
import { RangeSchema, TransformSchema, validateSource } from "@bodash/core"
import { listRepositories, readSource } from "@/lib/gateway"
import { connectors } from "@/lib/plugins"

export const dynamic = "force-dynamic"

const parseJson = (raw: string | undefined, what: string) => {
  if (!raw) return undefined
  try {
    return JSON.parse(raw) as unknown
  } catch {
    throw new Error(`${what}: not valid JSON`)
  }
}

/**
 * Connector data — lets the AI inspect real entity shapes (and try a range /
 * transform) before designing a view. `repos` = '*' or comma-separated
 * repository ids: fetched per repository and merged, like a widget would.
 * `range` / `transform` = JSON, as in a widget's source; the response has the
 * derived `shape` and its `rows`.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/data/[connector]/[resource]">) {
  const { connector, resource } = await ctx.params
  try {
    const { repos: reposParam, range: rangeParam, transform: transformParam, ...params } = Object.fromEntries(req.nextUrl.searchParams)
    const scope = !reposParam || reposParam === "*" ? "*" : reposParam.split(",").map((s) => s.trim()).filter(Boolean)
    const range = rangeParam ? RangeSchema.parse(parseJson(rangeParam, "range")) : undefined
    const transform = transformParam ? TransformSchema.parse(parseJson(transformParam, "transform")) : undefined
    const entity = connectors.get(connector)?.manifest.resources.find((r) => r.id === resource)?.entity
    const errors = entity ? validateSource(entity, { range, transform }) : []
    if (errors.length) return Response.json({ errors }, { status: 400 })
    const out = await readSource({ connector, resource, params, range, transform }, { repo: scope.length ? scope : "*" }, await listRepositories())
    return Response.json({
      shape: out.shape,
      ...(out.shape === "list" ? { data: out.data } : { rows: out.rows }),
      recordCount: out.recordCount,
      mode: out.mode,
      repos: out.repos.map((r) => r.id),
      truncated: out.truncated,
      warnings: out.warnings,
    })
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 })
  }
}
