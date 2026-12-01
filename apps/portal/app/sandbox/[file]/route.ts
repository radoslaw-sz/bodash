import { runtimeCss, runtimeHash, runtimeJs } from "@bodash/sandbox/runtime"
import type { NextRequest } from "next/server"

/**
 * The sandbox runtime, a static asset of this build: /sandbox/runtime.<hash>.js
 * and .css. The frame's CSP allows exactly this URL; it never redirects (a CSP
 * path match does not survive a redirect). Public — frames have an opaque
 * origin and send no cookies; there is no user data in it.
 */
export async function GET(_req: NextRequest, ctx: RouteContext<"/sandbox/[file]">) {
  const { file } = await ctx.params
  const headers = { "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", "cross-origin-resource-policy": "cross-origin" }
  if (file === `runtime.${runtimeHash}.js`) return new Response(runtimeJs, { headers: { ...headers, "content-type": "text/javascript; charset=utf-8" } })
  if (file === `runtime.${runtimeHash}.css`) return new Response(runtimeCss, { headers: { ...headers, "content-type": "text/css; charset=utf-8" } })
  return new Response("not found", { status: 404, headers: { "cache-control": "no-store" } })
}
