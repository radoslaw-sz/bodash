import type { NextRequest } from "next/server"
import { renderPrompt } from "@/lib/gateway"

export const dynamic = "force-dynamic"

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/prompts/[name]">) {
  const { name } = await ctx.params
  const text = await renderPrompt(name)
  return text ? Response.json({ name, text }) : Response.json({ error: `unknown prompt "${name}"` }, { status: 404 })
}
