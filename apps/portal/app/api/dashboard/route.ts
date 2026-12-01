import { demoDenied } from "@/lib/demo"
import { getDashboard, pinCard, portalUrl, saveDashboardLayout, unpinCard } from "@/lib/gateway"

export const dynamic = "force-dynamic"

/** Cards on the main dashboard (12-column grid, rows of ~80px). */
export async function GET() {
  return Response.json({ ...(await getDashboard()), url: `${portalUrl()}/` })
}

/** Replace the whole layout: `{ items: [{ viewId, cardId?, x, y, w, h }] }` (cardId omitted = the view's first card). */
export async function PUT(req: Request) {
  const denied = demoDenied()
  if (denied) return denied
  const result = await saveDashboardLayout(await req.json().catch(() => null))
  if ("errors" in result) return Response.json({ errors: result.errors }, { status: 422 })
  return Response.json(result)
}

/** `{ viewId, cardId?, action: "pin" | "unpin" }` — add one of a view's cards (first free slot; main card without cardId) or remove it (all of the view's cards without cardId). */
export async function POST(req: Request) {
  const denied = demoDenied()
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as { viewId?: unknown; cardId?: unknown; action?: unknown } | null
  const viewId = typeof body?.viewId === "string" ? body.viewId : ""
  const cardId = typeof body?.cardId === "string" && body.cardId ? body.cardId : undefined
  if (!viewId || (body?.action !== "pin" && body?.action !== "unpin"))
    return Response.json({ errors: ['expected { viewId: string, cardId?: string, action: "pin" | "unpin" }'] }, { status: 422 })
  const result = body.action === "pin" ? await pinCard(viewId, cardId) : await unpinCard(viewId, cardId)
  if ("errors" in result) return Response.json({ errors: result.errors }, { status: 422 })
  return Response.json(result)
}
