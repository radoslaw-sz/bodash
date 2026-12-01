import type { NextRequest } from "next/server"
import { demoDenied } from "@/lib/demo"
import { store } from "@/lib/gateway"

export const dynamic = "force-dynamic"

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/scans/[repoId]">) {
  const { repoId } = await ctx.params
  const scan = await store.scans.get(decodeURIComponent(repoId))
  return scan ? Response.json({ scan }) : Response.json({ error: `no scan for "${repoId}"` }, { status: 404 })
}

export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/scans/[repoId]">) {
  const denied = demoDenied()
  if (denied) return denied
  const { repoId } = await ctx.params
  await store.progress.delete(decodeURIComponent(repoId))
  return (await store.scans.delete(decodeURIComponent(repoId)))
    ? new Response(null, { status: 204 })
    : Response.json({ error: `no scan for "${repoId}"` }, { status: 404 })
}
