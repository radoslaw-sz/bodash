import type { NextRequest } from "next/server"
import { fetchResource } from "@/lib/gateway"

export const dynamic = "force-dynamic"

/** Raw connector data — lets the AI inspect real entity shapes before designing a view. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/data/[connector]/[resource]">) {
  const { connector, resource } = await ctx.params
  try {
    const params = Object.fromEntries(req.nextUrl.searchParams)
    return Response.json(await fetchResource(connector, resource, params))
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 })
  }
}
