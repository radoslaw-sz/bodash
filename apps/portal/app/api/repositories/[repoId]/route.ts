import type { NextRequest } from "next/server"
import { getRepository } from "@/lib/gateway"

export const dynamic = "force-dynamic"

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/repositories/[repoId]">) {
  const id = decodeURIComponent((await ctx.params).repoId)
  const repository = await getRepository(id)
  return repository ? Response.json({ repository }) : Response.json({ error: `unknown repository "${id}"` }, { status: 404 })
}
