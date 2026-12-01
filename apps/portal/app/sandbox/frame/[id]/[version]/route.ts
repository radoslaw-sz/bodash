import { buildFrameHtml, frameCsp, runtimeAssets } from "@bodash/sandbox/frame"
import { runtimeHash } from "@bodash/sandbox/runtime"
import type { NextRequest } from "next/server"
import { getSandboxBlockStore } from "@/lib/sandbox"

/**
 * A sandbox frame served from its own origin (BODASH_SANDBOX_ORIGIN): the
 * same document as the srcdoc frame, with the CSP also as a header. Only for
 * deployments that point that origin at this Portal; without it, frames are
 * srcdoc documents and this route is unused.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/sandbox/frame/[id]/[version]">) {
  const origin = process.env.BODASH_SANDBOX_ORIGIN?.replace(/\/$/, "")
  if (!origin) return new Response("not found", { status: 404 })
  const { id, version } = await ctx.params
  const block = /^\d+$/.test(version) ? await getSandboxBlockStore().get(id, Number(version)) : undefined
  if (!block) return new Response("not found", { status: 404 })
  const assets = runtimeAssets(origin, runtimeHash)
  return new Response(buildFrameHtml(assets, block.compiled), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": frameCsp(assets, block.compiled),
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      vary: req.headers.get("host") ? "host" : "",
    },
  })
}
