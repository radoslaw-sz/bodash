import type { NextRequest } from "next/server"
import { recordAudit, writerOf } from "@/lib/auth"
import { demoDenied } from "@/lib/demo"
import { store } from "@/lib/gateway"

export const dynamic = "force-dynamic"

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/scans/[repoId]">) {
  const { repoId } = await ctx.params
  const scan = await store.scans.get(decodeURIComponent(repoId))
  return scan ? Response.json({ scan }) : Response.json({ error: `no scan for "${repoId}"` }, { status: 404 })
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/scans/[repoId]">) {
  const denied = demoDenied()
  if (denied) return denied
  const { repoId } = await ctx.params
  await store.progress.delete(decodeURIComponent(repoId))
  if (!(await store.scans.delete(decodeURIComponent(repoId)))) return Response.json({ error: `no scan for "${repoId}"` }, { status: 404 })
  await recordAudit(await writerOf(req), "scan.delete", decodeURIComponent(repoId))
  return new Response(null, { status: 204 })
}
