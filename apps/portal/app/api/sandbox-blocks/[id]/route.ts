import { summarizeSandboxBlock } from "@bodash/core"
import type { NextRequest } from "next/server"
import { recordAudit, writerOf } from "@/lib/auth"
import { demoDenied } from "@/lib/demo"
import { getSandboxBlockStore, promotionNote, promotionsOf, removeSandboxBlock, sandboxUsage, versionKey } from "@/lib/sandbox"

export const dynamic = "force-dynamic"

/** A block's versions (without code) and the newest one in full, with its code; promoted versions say which catalog block replaced them. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/sandbox-blocks/[id]">) {
  const { id } = await ctx.params
  const [versions, usage] = await Promise.all([getSandboxBlockStore().versions(id), sandboxUsage()])
  if (!versions.length) return Response.json({ error: "not found" }, { status: 404 })
  const { compiled: _c, ...latest } = versions.at(-1)!
  return Response.json({
    latest: { ...latest, ...promotionNote(latest.id, latest.version) },
    ...(promotionsOf(id).length && { promotions: promotionsOf(id) }),
    versions: versions.map((v) => ({ ...summarizeSandboxBlock(v), ...promotionNote(v.id, v.version), usedBy: usage.get(versionKey(v.id, v.version)) ?? [] })),
  })
}

/** Deletes the block with every version; refused while widgets use it, unless ?force=1. */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/sandbox-blocks/[id]">) {
  const denied = demoDenied()
  if (denied) return denied
  const { id } = await ctx.params
  const r = await removeSandboxBlock(id, { force: req.nextUrl.searchParams.get("force") === "1" })
  if (!("ok" in r)) return Response.json({ errors: r.errors }, { status: r.status })
  await recordAudit(await writerOf(req), "sandbox.delete", id)
  return new Response(null, { status: 204 })
}
