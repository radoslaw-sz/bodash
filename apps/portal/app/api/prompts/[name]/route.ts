import type { NextRequest } from "next/server"
import { renderPrompt } from "@/lib/gateway"

export const dynamic = "force-dynamic"

/** Rendered prompt. Query params are prompt args, e.g. ?output=stdout or ?id=aws. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/prompts/[name]">) {
  const { name } = await ctx.params
  const args = Object.fromEntries(req.nextUrl.searchParams)
  const text = await renderPrompt(name, args)
  return text ? Response.json({ name, text }) : Response.json({ error: `unknown prompt "${name}"` }, { status: 404 })
}
