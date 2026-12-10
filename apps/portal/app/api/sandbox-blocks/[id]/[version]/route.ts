import type { NextRequest } from "next/server"
import { recordAudit, writerOf } from "@/lib/auth"
import { demoDenied } from "@/lib/demo"
import { getSandboxBlockStore, promotionNote, removeSandboxBlock, versionKey } from "@/lib/sandbox"

export const dynamic = "force-dynamic"

const versionOf = (v: string) => (/^\d+$/.test(v) ? Number(v) : undefined)

/** One version with its source code (the compiled output stays out; see ./bundle). */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/sandbox-blocks/[id]/[version]">) {
  const { id, version } = await ctx.params
  const v = versionOf(version)
  const block = v && (await getSandboxBlockStore().get(id, v))
  if (!block) return Response.json({ error: "not found" }, { status: 404 })
  const { compiled, ...rest } = block
  return Response.json({ block: { ...rest, sha256: compiled.sha256, ...promotionNote(block.id, block.version) } })
}

/** Deletes one version; refused (409) while a widget uses it. Its number is never handed out again. */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/sandbox-blocks/[id]/[version]">) {
  const denied = demoDenied()
  if (denied) return denied
  const { id, version } = await ctx.params
  const v = versionOf(version)
  if (!v) return Response.json({ errors: ["version: a positive integer"] }, { status: 400 })
  const r = await removeSandboxBlock(id, { version: v })
  if (!("ok" in r)) return Response.json({ errors: r.errors }, { status: r.status })
  await recordAudit(await writerOf(req), "sandbox.delete", versionKey(id, v))
  return new Response(null, { status: 204 })
}
