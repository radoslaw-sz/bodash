import type { NextRequest } from "next/server"
import { recordAudit, writerOf } from "@/lib/auth"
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
  const by = await writerOf(req)
  const view = await store.views.save(result.view, by)
  await recordAudit(by, existing ? "view.update" : "view.create", view.id)
  return Response.json({ view, url: `${portalUrl()}/views/${view.id}` })
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/views/[id]">) {
  const denied = demoDenied()
  if (denied) return denied
  const { id } = await ctx.params
  const by = await writerOf(req)
  if (!(await removeView(id))) return Response.json({ error: "not found" }, { status: 404 })
  await recordAudit(by, "view.delete", id)
  return new Response(null, { status: 204 })
}
