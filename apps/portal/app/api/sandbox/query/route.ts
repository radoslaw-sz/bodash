import { SandboxQuerySchema } from "@bodash/core"
import { demoDenied } from "@/lib/demo"
import { querySandbox } from "@/lib/gateway"

export const dynamic = "force-dynamic"

/** portal.query from a sandbox frame (through its host): the widget's own inputs, another range ≤ 90 days. */
export async function POST(req: Request) {
  const denied = demoDenied()
  if (denied) return denied
  const parsed = SandboxQuerySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return Response.json({ errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 422 })
  const r = await querySandbox(parsed.data)
  return "data" in r ? Response.json(r.data) : Response.json({ errors: r.errors }, { status: r.status })
}
