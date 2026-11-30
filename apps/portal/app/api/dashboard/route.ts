import { getDashboard, pinView, portalUrl, saveDashboardLayout, unpinView } from "@/lib/gateway"

export const dynamic = "force-dynamic"

/** Cards on the main dashboard (12-column grid, rows of ~80px). */
export async function GET() {
  return Response.json({ ...(await getDashboard()), url: `${portalUrl()}/` })
}

/** Replace the whole layout: `{ items: [{ viewId, x, y, w, h }] }`. */
export async function PUT(req: Request) {
  const result = await saveDashboardLayout(await req.json().catch(() => null))
  if ("errors" in result) return Response.json({ errors: result.errors }, { status: 422 })
  return Response.json(result)
}

/** `{ viewId, action: "pin" | "unpin" }` — add a view's card (first free slot) or remove it. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { viewId?: unknown; action?: unknown } | null
  const viewId = typeof body?.viewId === "string" ? body.viewId : ""
  if (!viewId || (body?.action !== "pin" && body?.action !== "unpin"))
    return Response.json({ errors: ['expected { viewId: string, action: "pin" | "unpin" }'] }, { status: 422 })
  const result = body.action === "pin" ? await pinView(viewId) : await unpinView(viewId)
  if ("errors" in result) return Response.json({ errors: result.errors }, { status: 422 })
  return Response.json(result)
}
