import { recordAudit, writerOf } from "@/lib/auth"
import { demoDenied } from "@/lib/demo"
import { listViews, portalUrl, store, validateView } from "@/lib/gateway"

export const dynamic = "force-dynamic"

export async function GET() {
  return Response.json({ views: await listViews() })
}

export async function POST(req: Request) {
  const denied = demoDenied()
  if (denied) return denied
  const body = await req.json().catch(() => null)
  const result = await validateView({ createdBy: "ai", ...body })
  if ("errors" in result) return Response.json({ errors: result.errors }, { status: 422 })
  const by = await writerOf(req)
  const view = await store.views.create(result.view, by)
  if (!view) return Response.json({ errors: [`view "${result.view.id}" already exists — use PUT /api/views/${result.view.id}`] }, { status: 409 })
  await recordAudit(by, "view.create", view.id)
  return Response.json({ view, url: `${portalUrl()}/views/${view.id}` }, { status: 201 })
}
