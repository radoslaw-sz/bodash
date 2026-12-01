import type { NextRequest } from "next/server"
import { getSandboxBlockStore } from "@/lib/sandbox"

export const dynamic = "force-dynamic"

/**
 * The compiled script + CSS of one version, for the frame. Versions never
 * change (a deleted number is never reused), so browsers may keep it forever.
 */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/sandbox-blocks/[id]/[version]/bundle">) {
  const { id, version } = await ctx.params
  const block = /^\d+$/.test(version) ? await getSandboxBlockStore().get(id, Number(version)) : undefined
  if (!block) return Response.json({ error: "not found" }, { status: 404, headers: { "cache-control": "no-store" } })
  return Response.json(block.compiled, { headers: { "cache-control": "private, max-age=31536000, immutable" } })
}
