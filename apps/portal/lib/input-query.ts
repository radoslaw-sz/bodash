import "server-only"
import { SandboxQuerySchema } from "@bodash/core"
import { demoDenied } from "./demo"
import { queryWidgetInput } from "./gateway"

/**
 * POST body { viewId, widgetId, input, range } → that widget's input re-read
 * with the range (≤ 90 days), for blocks that may query (sandbox blocks,
 * catalog blocks with `query: true`). Served at /api/blocks/query and, for
 * sandbox frames, /api/sandbox/query.
 */
export async function handleInputQuery(req: Request): Promise<Response> {
  const denied = demoDenied()
  if (denied) return denied
  const parsed = SandboxQuerySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return Response.json({ errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 422 })
  const r = await queryWidgetInput(parsed.data)
  return "data" in r ? Response.json(r.data) : Response.json({ errors: r.errors }, { status: r.status })
}
