import type { NextRequest } from "next/server"
import { demoDenied } from "@/lib/demo"
import { getView, portalUrl, removeView, store, validateView } from "@/lib/gateway"

export const dynamic = "force-dynamic"

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/views/[id]">) {
  const { id } = await ctx.params
  const view = await getView(id)
  return view ? Response.json({ view }) : Response.json({ error: "not found" }, { status: 404 })
}

export async function PUT(req: NextRequest, ctx: RouteContext<"/api/views/[id]">) {
  const denied = demoDenied()
  if (denied) return denied
  const { id } = await ctx.params
  const existing = await store.views.get(id)
  const body = await req.json().catch(() => null)
  const result = await validateView({ createdBy: existing?.createdBy ?? "ai", ...body, id }, existing)
  if ("errors" in result) return Response.json({ errors: result.errors }, { status: 422 })
  const view = await store.views.save(result.view)
  return Response.json({ view, url: `${portalUrl()}/views/${view.id}` })
}

export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/views/[id]">) {
  const denied = demoDenied()
  if (denied) return denied
  const { id } = await ctx.params
  return (await removeView(id)) ? new Response(null, { status: 204 }) : Response.json({ error: "not found" }, { status: 404 })
}
