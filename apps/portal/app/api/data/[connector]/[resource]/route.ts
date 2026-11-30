import type { NextRequest } from "next/server"
import { fetchScoped, listRepositories } from "@/lib/gateway"

export const dynamic = "force-dynamic"

/**
 * Raw connector data — lets the AI inspect real entity shapes before designing a view.
 * `repos` = '*' or comma-separated repository ids: fetched per repository and merged, like a widget would.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/data/[connector]/[resource]">) {
  const { connector, resource } = await ctx.params
  try {
    const { repos: reposParam, ...params } = Object.fromEntries(req.nextUrl.searchParams)
    const scope = !reposParam || reposParam === "*" ? "*" : reposParam.split(",").map((s) => s.trim()).filter(Boolean)
    const { data, mode, repos, truncated, warnings } = await fetchScoped({ connector, resource, params }, { repo: scope.length ? scope : "*" }, await listRepositories())
    return Response.json({ data, mode, repos: repos.map((r) => r.id), truncated, warnings })
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 })
  }
}
